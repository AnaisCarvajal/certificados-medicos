import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Subject } from 'rxjs';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import {
  DOCUMENTO,
  type AsignaturaCatalogo,
  type Estado,
  type JustificacionDatos,
  MAX_BYTES_DOCUMENTO,
  MENSAJES_DOCUMENTO,
  type RegistroJustificacion,
  type ResultadoJustificacion,
  type Revision,
  TEXTOS_ACEPTACION,
  MENSAJES,
  dentroDePlazo,
  formatearFecha,
  hoyEn,
  mensajeFueraDePlazo,
  rangosSeTraslapan,
  tieneFirmaPdf,
} from '../contrato';
import { AsignaturasService } from '../asignaturas/asignaturas.service';
import { LectorDocumento } from '../verificacion/lector-documento';
import {
  CRITERIOS_OBLIGATORIOS,
  MENSAJES_RECHAZO,
  MENSAJE_REVISION,
  NOTAS_REVISION,
  type Lectura,
  type ResultadoCriterios,
  decidirEstado,
  verificarCertificado,
} from '../verificacion/verificador';
import { AlmacenDocumentos } from './almacen-documentos';
import { JustificacionesRepositorio } from './justificaciones.repositorio';

export interface ArchivoSubido {
  buffer: Buffer;
  size: number;
  originalname: string;
  mimetype: string;
}

@Injectable()
export class JustificacionesService {
  private readonly logger = new Logger(JustificacionesService.name);

  /**
   * Emite cada justificación que la persona revisora deja APROBADA.
   * `NotificacionesService` se suscribe para avisar de inmediato si la licencia está en curso.
   * Se usa un Subject (patrón observador) para no crear una dependencia circular entre módulos.
   */
  readonly aprobadas = new Subject<RegistroJustificacion>();

  constructor(
    @Inject(CONFIGURACION) private readonly config: Configuracion,
    private readonly repositorio: JustificacionesRepositorio,
    private readonly almacen: AlmacenDocumentos,
    private readonly lector: LectorDocumento,
    private readonly asignaturas: AsignaturasService,
  ) {}

  async crear(
    datos: JustificacionDatos,
    archivo: ArchivoSubido | undefined,
  ): Promise<ResultadoJustificacion> {
    const pdf = this.validarArchivo(archivo);
    const asignaturas = await this.buscarAsignaturas(datos.codigos, datos.carrera);
    const fueraDePlazo = this.fueraDePlazo(datos);
    if (fueraDePlazo) {
      // Igual que un rechazo automático: no se guarda y no se lee el certificado.
      return {
        estado: 'RECHAZADA',
        observaciones: [fueraDePlazo],
        creadaEn: new Date().toISOString(),
      };
    }
    await this.evitarDuplicados(datos);

    const id = randomUUID();
    const ahora = new Date().toISOString();
    const sha256 = createHash('sha256').update(pdf).digest('hex');
    const notasInternas: string[] = [];

    // Un mismo PDF presentado por otro estudiante es una señal clara de certificado reutilizado.
    // Los RECHAZADOS en revisión no cuentan (los rechazados automáticamente ni siquiera se guardan): si
    // alguien se equivocó al escribir su RUT y vuelve a enviar el mismo archivo con el RUT correcto, no se
    // le debe bloquear. Un certificado en revisión o que ya sirvió para aprobar a otro RUT sí se detecta.
    const repetidos = (
      await this.repositorio.buscarPorHashDocumento(sha256)
    ).filter((r) => r.alumno.rut !== datos.rut && r.estado !== 'RECHAZADA');
    if (repetidos.length) {
      notasInternas.push(
        NOTAS_REVISION.documentoRepetido(repetidos.map((r) => r.id)),
      );
    }

    const { lectura, resultado } = await this.analizar(pdf, datos);
    const umbrales = this.config.verificacion;
    const decision = decidirEstado(lectura, resultado, umbrales);
    const { legible } = decision;
    let { observaciones } = decision;
    let rechazada = decision.estado === 'RECHAZADA';
    if (repetidos.length && !umbrales.revisionManual) {
      rechazada = true;
      // Sin revisión manual, decidirEstado nunca devuelve EN_REVISION: se suma este motivo a los que haya.
      observaciones = [...observaciones, MENSAJES_RECHAZO.documentoRepetido];
    }
    if (rechazada) {
      // Lo que no pasa la verificación automática no se guarda: se le dice al estudiante qué corregir.
      this.logger.log(
        `Envío rechazado sin guardar (${lectura.metodo}, confianza ${lectura.confianza})`,
      );
      return { estado: 'RECHAZADA', observaciones, creadaEn: ahora };
    }
    // Todo lo que pasa el filtro lo revisa una persona: el OCR confirma que estén los datos,
    // pero no puede saber si el documento es auténtico.
    const estado: Estado = 'EN_REVISION';
    observaciones = [MENSAJE_REVISION];
    // Alertas para quien revisa (en lenguaje simple; solo hay cuando un caso dudoso llega a revisión).
    // El detalle técnico de la lectura queda en `verificacion` y en el log, no aquí.
    const noEncontrado = CRITERIOS_OBLIGATORIOS.filter(
      (criterio) => !resultado.criterios[criterio],
    ).flatMap((criterio) => NOTAS_REVISION.faltantes[criterio] ?? []);
    if (!legible) {
      notasInternas.push(NOTAS_REVISION.ilegible);
    } else if (noEncontrado.length) {
      if (lectura.metodo === 'ocr') {
        notasInternas.push(NOTAS_REVISION.lecturaDudosa);
      }
      notasInternas.push(...noEncontrado);
    }
    if (resultado.rutDistinto) {
      // No se guarda el RUT encontrado: puede ser de otra persona (por ejemplo, el profesional).
      notasInternas.push(NOTAS_REVISION.rutDistinto);
    }

    const registro: RegistroJustificacion = {
      id,
      creadaEn: ahora,
      actualizadaEn: ahora,
      estado,
      motivo: datos.motivo,
      alumno: {
        nombreCompleto: datos.nombreCompleto,
        rut: datos.rut,
        correo: datos.correo,
      },
      carrera: datos.carrera,
      // Copia de cada asignatura al momento de enviarla (el coordinador/a puede no estar asignado todavía).
      asignaturas: asignaturas.map((asignatura) => ({
        codigo: asignatura.codigo,
        nombre: asignatura.nombre,
        coordinador: asignatura.coordinador,
        coordinadorEmail: asignatura.coordinadorEmail,
        notificacion: { enviada: false },
      })),
      fechaDesde: datos.fechaDesde,
      fechaHasta: datos.fechaHasta,
      nombreProfesional: datos.nombreProfesional,
      verificacion: {
        metodo: lectura.metodo,
        confianza: lectura.confianza,
        legible,
        criterios: resultado.criterios,
        fechasEncontradas: resultado.fechasEncontradas,
      },
      // El PDF se conserva solo hasta que la persona revisora decide (ver `revisar`).
      documento: {
        sha256,
        bytes: pdf.byteLength,
        archivo: await this.almacen.guardar(id, pdf),
      },
      observaciones,
      notasInternas,
      aceptaciones: {
        version: TEXTOS_ACEPTACION.version,
        declaracionVeraz: datos.declaracionVeraz,
        consentimientoDatos: datos.consentimientoDatos,
        aceptadasEn: ahora,
      },
    };
    await this.repositorio.guardar(registro);
    this.logger.log(
      `Justificación ${id}: ${estado} (${lectura.metodo}, confianza ${lectura.confianza}, ${asignaturas.length} asignatura(s))`,
    );

    return { id, estado, observaciones, creadaEn: ahora };
  }

  listar(estado?: Estado): Promise<RegistroJustificacion[]> {
    return this.repositorio.listar({ estado });
  }

  async obtener(id: string): Promise<RegistroJustificacion> {
    const registro = await this.repositorio.buscarPorId(id);
    if (!registro) {
      throw new NotFoundException('Justificación no encontrada');
    }
    return registro;
  }

  async obtenerDocumento(id: string): Promise<Buffer> {
    const registro = await this.obtener(id);
    if (!registro.documento.archivo) {
      throw new NotFoundException(
        'El documento ya no se conserva (solo se guarda mientras está en revisión)',
      );
    }
    return this.almacen.leer(registro.documento.archivo);
  }

  /** Borra una justificación y, si quedaba, su PDF en revisión. */
  async eliminar(id: string): Promise<void> {
    const registro = await this.obtener(id);
    if (registro.documento.archivo) {
      await this.almacen.eliminar(registro.documento.archivo);
    }
    await this.repositorio.eliminar(id);
    this.logger.log(`Justificación ${id} eliminada desde el panel`);
  }

  /** Borra TODAS las justificaciones y sus PDF (para dejar la BD limpia antes de una demo). */
  async eliminarTodas(): Promise<{ eliminadas: number }> {
    for (const registro of await this.repositorio.listar()) {
      if (registro.documento.archivo) {
        await this.almacen.eliminar(registro.documento.archivo);
      }
    }
    const eliminadas = await this.repositorio.eliminarTodas();
    this.logger.warn(
      `Se eliminaron ${eliminadas} justificaciones desde el panel`,
    );
    return { eliminadas };
  }

  /**
   * Decisión de la persona revisora. Tras decidir se elimina el PDF guardado (queda la trazabilidad:
   * datos, hash, decisión, fecha y motivo). Solo se puede decidir una vez.
   */
  async revisar(
    id: string,
    revision: Revision,
  ): Promise<RegistroJustificacion> {
    const registro = await this.obtener(id);
    if (registro.estado !== 'EN_REVISION') {
      throw new ConflictException({
        message: 'Esta justificación ya fue revisada',
      });
    }
    const ahora = new Date().toISOString();
    if (registro.documento.archivo) {
      await this.almacen.eliminar(registro.documento.archivo);
    }
    const actualizado: RegistroJustificacion = {
      ...registro,
      estado: revision.decision,
      actualizadaEn: ahora,
      documento: { ...registro.documento, archivo: undefined },
      revision: {
        revisadaEn: ahora,
        decision: revision.decision,
        comentario: revision.comentario,
      },
      // Al rechazar, el motivo (obligatorio) es lo que se le informa al estudiante.
      observaciones:
        revision.decision === 'RECHAZADA' && revision.comentario
          ? [revision.comentario]
          : [],
      // El estado de aviso de cada asignatura se conserva: nunca se avisa dos veces lo mismo.
    };
    await this.repositorio.guardar(actualizado);
    if (actualizado.estado === 'APROBADA') {
      this.aprobadas.next(actualizado);
    }
    return actualizado;
  }

  /**
   * Plazo de 48 h contado desde el último día de licencia (ver `PLAZO_ENVIO_DIAS`).
   * Devuelve el motivo de rechazo, o null si está dentro de plazo (o el control está desactivado).
   */
  private fueraDePlazo(datos: JustificacionDatos): string | null {
    const plazo = this.config.verificacion.plazoEnvioDias;
    if (plazo == null) {
      return null;
    }
    const hoy = hoyEn(this.config.notificaciones.zonaHoraria);
    return dentroDePlazo(datos.fechaDesde, datos.fechaHasta, hoy, plazo)
      ? null
      : mensajeFueraDePlazo(datos.fechaDesde, datos.fechaHasta, plazo);
  }

  /** Todas las asignaturas deben existir en el catálogo y ser de la carrera elegida; si no, 400 indicando cuáles. */
  private async buscarAsignaturas(
    codigos: readonly string[],
    carrera: string,
  ): Promise<AsignaturaCatalogo[]> {
    if (!(await this.asignaturas.existeCarrera(carrera))) {
      throw new BadRequestException({
        message: 'Revisa los datos del formulario',
        errores: { carrera: MENSAJES.carrera },
      });
    }
    const encontradas = await Promise.all(
      codigos.map((codigo) => this.asignaturas.buscarPorCodigo(codigo)),
    );
    const faltantes = codigos.filter((_, i) => !encontradas[i]);
    if (faltantes.length) {
      throw new BadRequestException({
        message: 'Revisa los datos del formulario',
        errores: {
          codigos: `No existe la asignatura con código ${faltantes.join(', ')}`,
        },
      });
    }
    const otraCarrera = (encontradas as AsignaturaCatalogo[]).filter(
      (asignatura) => !asignatura.carreras.some((c) => c.carrera === carrera),
    );
    if (otraCarrera.length) {
      throw new BadRequestException({
        message: 'Revisa los datos del formulario',
        errores: {
          codigos: `${otraCarrera.map((a) => a.nombre).join(', ')} no es de la carrera ${await this.asignaturas.nombreCarrera(carrera)}`,
        },
      });
    }
    return encontradas as AsignaturaCatalogo[];
  }

  /**
   * Evita duplicados: la misma persona no puede justificar dos veces la misma asignatura en días que se
   * traslapan (p. ej. licencia del 1 al 3 y otra del 2 al 4), salvo que la anterior haya sido rechazada.
   */
  private async evitarDuplicados(datos: JustificacionDatos): Promise<void> {
    for (const previa of await this.repositorio.listar()) {
      if (
        previa.alumno.rut !== datos.rut ||
        previa.estado === 'RECHAZADA' ||
        !rangosSeTraslapan(
          previa.fechaDesde,
          previa.fechaHasta,
          datos.fechaDesde,
          datos.fechaHasta,
        )
      ) {
        continue;
      }
      const repetidas = previa.asignaturas.filter((a) =>
        datos.codigos.includes(a.codigo),
      );
      if (repetidas.length) {
        const dias =
          previa.fechaHasta && previa.fechaHasta !== previa.fechaDesde
            ? `del ${formatearFecha(previa.fechaDesde)} al ${formatearFecha(previa.fechaHasta)}`
            : `el ${formatearFecha(previa.fechaDesde)}`;
        throw new ConflictException({
          message: `Ya justificaste ${repetidas.map((a) => a.nombre).join(', ')} para días que se cruzan con esta licencia (${dias}, folio ${previa.id}).`,
        });
      }
    }
  }

  private validarArchivo(archivo: ArchivoSubido | undefined): Uint8Array {
    const error = (mensaje: string) =>
      new BadRequestException({
        message: 'Revisa el documento adjunto',
        errores: { [DOCUMENTO.campo]: mensaje },
      });
    if (!archivo || archivo.size === 0) {
      throw error(MENSAJES_DOCUMENTO.requerido);
    }
    if (archivo.size > MAX_BYTES_DOCUMENTO) {
      throw error(MENSAJES_DOCUMENTO.tamano);
    }
    const bytes = new Uint8Array(archivo.buffer);
    if (!tieneFirmaPdf(bytes)) {
      throw error(MENSAJES_DOCUMENTO.noEsPdf);
    }
    return bytes;
  }

  /**
   * Lee el PDF y aplica los criterios. Si un PDF con texto no cumple todo, se intenta además OCR
   * (hay certificados con plantilla digital y datos pegados como imagen).
   */
  private async analizar(
    pdf: Uint8Array,
    datos: JustificacionDatos,
  ): Promise<{ lectura: Lectura; resultado: ResultadoCriterios }> {
    let lectura: Lectura;
    try {
      lectura = await this.lector.leer(pdf);
    } catch (error) {
      this.logger.warn(`No se pudo leer el PDF: ${String(error)}`);
      lectura = { texto: '', metodo: 'ninguno', confianza: 0 };
    }
    let resultado = verificarCertificado(lectura.texto, datos);
    const cumple = CRITERIOS_OBLIGATORIOS.every((c) => resultado.criterios[c]);
    if (!cumple && lectura.metodo === 'texto') {
      try {
        const ocr = await this.lector.leerConOcr(pdf);
        const combinada: Lectura = {
          texto: `${lectura.texto}\n${ocr.texto}`,
          metodo: 'texto',
          confianza: lectura.confianza,
        };
        const conOcr = verificarCertificado(combinada.texto, datos);
        if (
          Object.values(conOcr.criterios).filter(Boolean).length >
          Object.values(resultado.criterios).filter(Boolean).length
        ) {
          lectura = { ...combinada, metodo: 'ocr', confianza: ocr.confianza };
          resultado = conOcr;
        }
      } catch (error) {
        this.logger.warn(`OCR adicional falló: ${String(error)}`);
      }
    }
    return { lectura, resultado };
  }
}
