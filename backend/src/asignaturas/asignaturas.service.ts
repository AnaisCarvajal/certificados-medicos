import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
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

const errorDeCampos = (errores: Record<string, string>) =>
  new BadRequestException({ message: 'Revisa los datos', errores });

const porNombre = (a: { nombre: string; codigo: string }, b: { nombre: string; codigo: string }) =>
  a.nombre.localeCompare(b.nombre, 'es') || a.codigo.localeCompare(b.codigo);

/** Catálogo académico: carreras (solo lectura), coordinadores/as y asignaturas. */
@Injectable()
export class AsignaturasService {
  private readonly logger = new Logger(AsignaturasService.name);

  constructor(private readonly repositorio: CatalogoRepositorio) {}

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
    return (await this.listarCatalogo())
      .map(({ codigo, nombre, coordinador, carreras }) => ({ codigo, nombre, coordinador, carreras }))
      .sort(porNombre);
  }

  /** Con el nombre y correo vigentes de cada coordinador/a (para validar envíos y avisar). */
  async listarCatalogo(): Promise<AsignaturaCatalogo[]> {
    return (await this.listarAsignaturasAdmin()).map(({ coordinadorId: _id, ...a }) => a);
  }

  async buscarPorCodigo(codigo: string): Promise<AsignaturaCatalogo | undefined> {
    return (await this.listarCatalogo()).find((asignatura) => asignatura.codigo === codigo);
  }

  // ── Panel: asignaturas ─────────────────────────────────────────────────────────────────

  async listarAsignaturasAdmin(): Promise<AsignaturaAdmin[]> {
    const datos = await this.repositorio.leer();
    const porId = new Map(datos.coordinadores.map((c) => [c.id, c]));
    return datos.asignaturas
      .map((a) => this.resolver(a, a.coordinadorId ? porId.get(a.coordinadorId) : undefined))
      .sort(porNombre);
  }

  async crearAsignatura(entrada: AsignaturaEntrada): Promise<AsignaturaAdmin> {
    const datos = await this.repositorio.leer();
    const existente = datos.asignaturas.find((a) => a.codigo === entrada.codigo);
    if (existente) {
      throw new ConflictException({
        message: 'Revisa los datos de la asignatura',
        errores: { codigo: `El código ${entrada.codigo} ya existe (${existente.nombre})` },
      });
    }
    const coordinador = this.validarReferencias(datos, entrada);
    const asignatura: AsignaturaRegistro = {
      codigo: entrada.codigo,
      nombre: entrada.nombre,
      coordinadorId: entrada.coordinadorId,
      carreras: entrada.carreras.map((carrera) => ({ carrera, semestre: null })),
    };
    await this.repositorio.guardarAsignaturas([asignatura]);
    this.logger.log(`Asignatura ${entrada.codigo} creada desde el panel`);
    return this.resolver(asignatura, coordinador);
  }

  async actualizarAsignatura(codigo: string, cambios: AsignaturaEdicion): Promise<AsignaturaAdmin> {
    const datos = await this.repositorio.leer();
    const actual = datos.asignaturas.find((a) => a.codigo === codigo);
    if (!actual) {
      throw new NotFoundException('Asignatura no encontrada');
    }
    const coordinador = this.validarReferencias(datos, cambios);
    const asignatura: AsignaturaRegistro = {
      codigo,
      nombre: cambios.nombre,
      coordinadorId: cambios.coordinadorId,
      // Se conserva el semestre que trajo Banner para las carreras que se mantienen.
      carreras: cambios.carreras.map((carrera) => ({
        carrera,
        semestre: actual.carreras.find((c) => c.carrera === carrera)?.semestre ?? null,
      })),
    };
    await this.repositorio.guardarAsignaturas([asignatura]);
    this.logger.log(`Asignatura ${codigo} actualizada desde el panel`);
    return this.resolver(asignatura, coordinador);
  }

  /**
   * Las justificaciones ya enviadas guardan su propia copia de la asignatura,
   * así que borrarla del catálogo no las afecta (solo deja de aparecer en el formulario).
   */
  async eliminarAsignatura(codigo: string): Promise<void> {
    if (!(await this.repositorio.eliminarAsignatura(codigo))) {
      throw new NotFoundException('Asignatura no encontrada');
    }
    this.logger.log(`Asignatura ${codigo} eliminada desde el panel`);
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

  private validarReferencias(datos: DatosCatalogo, a: AsignaturaEdicion): Coordinador | undefined {
    const errores: Record<string, string> = {};
    const desconocidas = a.carreras.filter((codigo) => !datos.carreras.some((c) => c.codigo === codigo));
    if (desconocidas.length) {
      errores['carreras'] = `No existe la carrera ${desconocidas.join(', ')}`;
    }
    const coordinador = a.coordinadorId
      ? datos.coordinadores.find((c) => c.id === a.coordinadorId)
      : undefined;
    if (a.coordinadorId && !coordinador) {
      errores['coordinadorId'] = 'Elige un coordinador/a de la lista';
    }
    if (Object.keys(errores).length) {
      throw errorDeCampos(errores);
    }
    return coordinador;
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
      codigo: a.codigo,
      nombre: a.nombre,
      carreras: a.carreras,
      coordinadorId: coordinador ? a.coordinadorId : null,
      coordinador: coordinador?.nombre ?? null,
      coordinadorEmail: coordinador?.correo ?? null,
    };
  }
}
