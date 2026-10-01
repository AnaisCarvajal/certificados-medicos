import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import {
  DOCUMENTO,
  type Estado,
  type JustificacionDatos,
  MAX_BYTES_DOCUMENTO,
  MENSAJES_DOCUMENTO,
  type RegistroJustificacion,
  type ResultadoJustificacion,
  type Revision,
  tieneFirmaPdf,
} from '../contrato';
import { AsignaturasService } from '../asignaturas/asignaturas.service';
import { LectorDocumento } from '../verificacion/lector-documento';
import {
  CRITERIOS_OBLIGATORIOS,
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
    const asignatura = await this.asignaturas.buscarPorNrc(datos.nrc);
    if (!asignatura) {
      throw new BadRequestException({
        message: 'Revisa los datos del formulario',
        errores: { nrc: 'La asignatura seleccionada no existe' },
      });
    }

    // Evita duplicados: misma persona, misma asignatura y misma fecha (salvo que la anterior fuera rechazada).
    const previa = (await this.repositorio.listar()).find(
      (r) =>
        r.alumno.rut === datos.rut &&
        r.asignatura.nrc === datos.nrc &&
        r.fechaDesde === datos.fechaDesde &&
        r.estado !== 'RECHAZADA',
    );
    if (previa) {
      throw new ConflictException({
        message: `Ya enviaste una justificación para esta asignatura y fecha (folio ${previa.id}).`,
      });
    }

    const id = randomUUID();
    const ahora = new Date().toISOString();
    const sha256 = createHash('sha256').update(pdf).digest('hex');
    const notasInternas: string[] = [];

    // Un mismo PDF presentado por otro estudiante es una señal clara de certificado reutilizado.
    const repetidos = (
      await this.repositorio.buscarPorHashDocumento(sha256)
    ).filter((r) => r.alumno.rut !== datos.rut);
    if (repetidos.length) {
      notasInternas.push(
        `Documento idéntico presentado antes por otro RUT (${repetidos.map((r) => r.id).join(', ')}).`,
      );
    }

    const { lectura, resultado } = await this.analizar(pdf, datos);
    const umbrales = this.config.verificacion;
    let { estado, legible, observaciones } = decidirEstado(
      lectura,
      resultado,
      umbrales,
    );
    if (repetidos.length && estado !== 'RECHAZADA') {
      estado = 'EN_REVISION';
      observaciones = [
        'Tu certificado quedó en revisión y una persona lo revisará.',
      ];
    }
    if (!legible) {
      notasInternas.push(
        `Lectura automática insuficiente (método ${lectura.metodo}, confianza ${lectura.confianza}).`,
      );
    } else if (estado === 'EN_REVISION' && !repetidos.length) {
      notasInternas.push(
        `OCR con confianza ${lectura.confianza}: ${resultado.faltantes.join(' ')}`,
      );
    }

    const registro: RegistroJustificacion = {
      id,
      creadaEn: ahora,
      actualizadaEn: ahora,
      estado,
      motivo: datos.motivo,
      alumno: { nombreCompleto: datos.nombreCompleto, rut: datos.rut },
      carrera: datos.carrera,
      asignatura,
      tipoActividad: datos.tipoActividad,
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
      // Solo se conserva el PDF si una persona debe revisarlo.
      documento: {
        sha256,
        bytes: pdf.byteLength,
        archivo:
          estado === 'EN_REVISION'
            ? await this.almacen.guardar(id, pdf)
            : undefined,
      },
      observaciones,
      notasInternas,
      notificacion: { enviada: false },
    };
    await this.repositorio.guardar(registro);
    this.logger.log(
      `Justificación ${id}: ${estado} (${lectura.metodo}, confianza ${lectura.confianza})`,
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

  /** Decisión de la persona revisora. Tras decidir, se elimina el PDF guardado. */
  async revisar(
    id: string,
    revision: Revision,
  ): Promise<RegistroJustificacion> {
    const registro = await this.obtener(id);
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
      observaciones: revision.comentario
        ? [revision.comentario]
        : registro.observaciones,
      notificacion: { enviada: false },
    };
    await this.repositorio.guardar(actualizado);
    return actualizado;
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
