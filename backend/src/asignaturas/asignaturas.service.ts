import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import {
  type Asignatura,
  type AsignaturaAdmin,
  type AsignaturaCatalogo,
  type AsignaturaEdicion,
  type AsignaturaEntrada,
  type Carrera,
  type Coordinador,
  type CoordinadorAdmin,
  type CoordinadorEntrada,
} from '../contrato';
import {
  type AsignaturaRegistro,
  CatalogoRepositorio,
  type DatosCatalogo,
} from './catalogo.repositorio';
import { FuenteAsignaturas } from './fuente-asignaturas';

const errorDeCampos = (errores: Record<string, string>) =>
  new BadRequestException({ message: 'Revisa los datos', errores });

/** Catálogo académico: carreras (solo lectura), coordinadores/as y asignaturas. */
@Injectable()
export class AsignaturasService {
  private readonly logger = new Logger(AsignaturasService.name);

  constructor(
    @Inject(CONFIGURACION) private readonly config: Configuracion,
    private readonly fuente: FuenteAsignaturas,
    private readonly repositorio: CatalogoRepositorio,
  ) {}

  // ── Carreras ───────────────────────────────────────────────────────────────────────────

  async listarCarreras(): Promise<Carrera[]> {
    return (await this.repositorio.leer()).carreras;
  }

  async existeCarrera(codigo: string): Promise<boolean> {
    return (await this.listarCarreras()).some((c) => c.codigo === codigo);
  }

  /** "ENF" → "Enfermería". Si no existe, el código tal cual. */
  async nombreCarrera(codigo: string): Promise<string> {
    return (await this.listarCarreras()).find((c) => c.codigo === codigo)?.nombre ?? codigo;
  }

  // ── Asignaturas (lectura) ──────────────────────────────────────────────────────────────

  /** Lista para el formulario: sin correos, ordenada por nombre. */
  async listarPublicas(): Promise<Asignatura[]> {
    return (await this.fuente.listar())
      .map(({ nrc, nombre, coordinador, carrera }) => ({ nrc, nombre, coordinador, carrera }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.nrc.localeCompare(b.nrc));
  }

  /** Con el nombre y correo vigentes de cada coordinador/a (para validar envíos y avisar). */
  listarCatalogo(): Promise<AsignaturaCatalogo[]> {
    return this.fuente.listar();
  }

  async buscarPorNrc(nrc: string): Promise<AsignaturaCatalogo | undefined> {
    return (await this.fuente.listar()).find((asignatura) => asignatura.nrc === nrc);
  }

  // ── Panel: asignaturas ─────────────────────────────────────────────────────────────────

  async listarAsignaturasAdmin(): Promise<AsignaturaAdmin[]> {
    const datos = await this.datosEditables();
    const porId = new Map(datos.coordinadores.map((c) => [c.id, c]));
    return datos.asignaturas.map((a) => this.resolver(a, porId.get(a.coordinadorId)));
  }

  async crearAsignatura(entrada: AsignaturaEntrada): Promise<AsignaturaAdmin> {
    const datos = await this.datosEditables();
    const existente = datos.asignaturas.find((a) => a.nrc === entrada.nrc);
    if (existente) {
      throw new ConflictException({
        message: 'Revisa los datos de la asignatura',
        errores: { nrc: `El NRC ${entrada.nrc} ya existe (${existente.nombre})` },
      });
    }
    const coordinador = this.validarReferencias(datos, entrada);
    await this.repositorio.guardarAsignatura(entrada);
    this.logger.log(`Asignatura ${entrada.nrc} creada desde el panel`);
    return this.resolver(entrada, coordinador);
  }

  async actualizarAsignatura(nrc: string, cambios: AsignaturaEdicion): Promise<AsignaturaAdmin> {
    const datos = await this.datosEditables();
    if (!datos.asignaturas.some((a) => a.nrc === nrc)) {
      throw new NotFoundException('Asignatura no encontrada');
    }
    const coordinador = this.validarReferencias(datos, cambios);
    const asignatura: AsignaturaRegistro = { ...cambios, nrc };
    await this.repositorio.guardarAsignatura(asignatura);
    this.logger.log(`Asignatura ${nrc} actualizada desde el panel`);
    return this.resolver(asignatura, coordinador);
  }

  /**
   * Las justificaciones ya enviadas guardan su propia copia de la asignatura,
   * así que borrarla del catálogo no las afecta (solo deja de aparecer en el formulario).
   */
  async eliminarAsignatura(nrc: string): Promise<void> {
    await this.datosEditables();
    if (!(await this.repositorio.eliminarAsignatura(nrc))) {
      throw new NotFoundException('Asignatura no encontrada');
    }
    this.logger.log(`Asignatura ${nrc} eliminada desde el panel`);
  }

  // ── Panel: coordinadores/as ────────────────────────────────────────────────────────────

  async listarCoordinadores(): Promise<CoordinadorAdmin[]> {
    const { coordinadores, asignaturas } = await this.repositorio.leer();
    return coordinadores.map((c) => ({
      ...c,
      asignaturas: asignaturas.filter((a) => a.coordinadorId === c.id).length,
    }));
  }

  async crearCoordinador(entrada: CoordinadorEntrada): Promise<CoordinadorAdmin> {
    const datos = await this.repositorio.leer();
    this.validarCorreoUnico(datos, entrada.correo);
    const coordinador: Coordinador = { id: randomUUID(), ...entrada };
    await this.repositorio.guardarCoordinador(coordinador);
    this.logger.log(`Coordinador/a ${coordinador.id} creado desde el panel`);
    return { ...coordinador, asignaturas: 0 };
  }

  /** Cambiar el correo aquí lo cambia para TODAS sus asignaturas (y para los avisos pendientes). */
  async actualizarCoordinador(id: string, entrada: CoordinadorEntrada): Promise<CoordinadorAdmin> {
    const datos = await this.repositorio.leer();
    if (!datos.coordinadores.some((c) => c.id === id)) {
      throw new NotFoundException('Coordinador/a no encontrado');
    }
    this.validarCorreoUnico(datos, entrada.correo, id);
    const coordinador: Coordinador = { id, ...entrada };
    await this.repositorio.guardarCoordinador(coordinador);
    this.logger.log(`Coordinador/a ${id} actualizado desde el panel`);
    return {
      ...coordinador,
      asignaturas: datos.asignaturas.filter((a) => a.coordinadorId === id).length,
    };
  }

  /** Solo si no tiene asignaturas: primero hay que asignárselas a otra persona. */
  async eliminarCoordinador(id: string): Promise<void> {
    const datos = await this.repositorio.leer();
    const coordinador = datos.coordinadores.find((c) => c.id === id);
    if (!coordinador) {
      throw new NotFoundException('Coordinador/a no encontrado');
    }
    const aCargo = datos.asignaturas.filter((a) => a.coordinadorId === id);
    if (aCargo.length) {
      throw new ConflictException({
        message: `${coordinador.nombre} coordina ${aCargo.length} asignatura(s). Asígnalas a otra persona antes de eliminarla.`,
      });
    }
    await this.repositorio.eliminarCoordinador(id);
    this.logger.log(`Coordinador/a ${id} eliminado desde el panel`);
  }

  // ── Apoyo ──────────────────────────────────────────────────────────────────────────────

  /** Con ASIGNATURAS_FUENTE=api las asignaturas vienen de afuera: no se editan aquí. */
  private async datosEditables(): Promise<DatosCatalogo> {
    if (this.config.asignaturas.fuente === 'api') {
      throw new ConflictException({
        message:
          'Las asignaturas vienen de la API institucional (ASIGNATURAS_FUENTE=api): se editan allá.',
      });
    }
    return this.repositorio.leer();
  }

  private validarReferencias(datos: DatosCatalogo, a: AsignaturaEdicion): Coordinador {
    const errores: Record<string, string> = {};
    if (!datos.carreras.some((c) => c.codigo === a.carrera)) {
      errores['carrera'] = `No existe la carrera ${a.carrera}`;
    }
    const coordinador = datos.coordinadores.find((c) => c.id === a.coordinadorId);
    if (!coordinador) {
      errores['coordinadorId'] = 'Elige un coordinador/a de la lista';
    }
    if (Object.keys(errores).length) {
      throw errorDeCampos(errores);
    }
    return coordinador!;
  }

  private validarCorreoUnico(datos: DatosCatalogo, correo: string, excepto?: string): void {
    const otro = datos.coordinadores.find((c) => c.correo === correo && c.id !== excepto);
    if (otro) {
      throw new ConflictException({
        message: 'Revisa los datos del coordinador/a',
        errores: { correo: `Ese correo ya es de ${otro.nombre}` },
      });
    }
  }

  private resolver(a: AsignaturaRegistro, coordinador?: Coordinador): AsignaturaAdmin {
    return {
      nrc: a.nrc,
      nombre: a.nombre,
      carrera: a.carrera,
      coordinadorId: a.coordinadorId,
      coordinador: coordinador?.nombre ?? '(sin coordinador)',
      coordinadorEmail: coordinador?.correo ?? '',
    };
  }
}
