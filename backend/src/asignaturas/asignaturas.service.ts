import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  type Asignatura,
  type AsignaturaCatalogo,
  type AsignaturaEdicion,
} from '../contrato';
import { CatalogoEditable, FuenteAsignaturas } from './fuente-asignaturas';

@Injectable()
export class AsignaturasService {
  private readonly logger = new Logger(AsignaturasService.name);

  constructor(private readonly fuente: FuenteAsignaturas) {}

  /** Lista para el formulario: sin correos, ordenada por nombre. */
  async listarPublicas(): Promise<Asignatura[]> {
    return (await this.fuente.listar()).map(
      ({ nrc, nombre, coordinador, carrera }) => ({
        nrc,
        nombre,
        coordinador,
        carrera,
      }),
    );
  }

  /** Lista completa (con correos) para el panel. */
  listarCatalogo(): Promise<AsignaturaCatalogo[]> {
    return this.fuente.listar();
  }

  async buscarPorNrc(nrc: string): Promise<AsignaturaCatalogo | undefined> {
    const catalogo = await this.fuente.listar();
    return catalogo.find((asignatura) => asignatura.nrc === nrc);
  }

  async crear(asignatura: AsignaturaCatalogo): Promise<AsignaturaCatalogo> {
    const catalogo = this.editable();
    const existente = await this.buscarPorNrc(asignatura.nrc);
    if (existente) {
      throw new ConflictException({
        message: 'Revisa los datos de la asignatura',
        errores: {
          nrc: `El NRC ${asignatura.nrc} ya existe (${existente.nombre})`,
        },
      });
    }
    await catalogo.guardar(asignatura);
    this.logger.log(`Asignatura ${asignatura.nrc} creada desde el panel`);
    return asignatura;
  }

  async actualizar(
    nrc: string,
    cambios: AsignaturaEdicion,
  ): Promise<AsignaturaCatalogo> {
    const catalogo = this.editable();
    if (!(await this.buscarPorNrc(nrc))) {
      throw new NotFoundException('Asignatura no encontrada');
    }
    const asignatura: AsignaturaCatalogo = { ...cambios, nrc };
    await catalogo.guardar(asignatura);
    this.logger.log(`Asignatura ${nrc} actualizada desde el panel`);
    return asignatura;
  }

  /**
   * Las justificaciones ya enviadas guardan su propia copia de la asignatura,
   * así que borrarla del catálogo no las afecta (solo deja de aparecer en el formulario).
   */
  async eliminar(nrc: string): Promise<void> {
    if (!(await this.editable().eliminar(nrc))) {
      throw new NotFoundException('Asignatura no encontrada');
    }
    this.logger.log(`Asignatura ${nrc} eliminada desde el panel`);
  }

  private editable(): CatalogoEditable {
    if (!(this.fuente instanceof CatalogoEditable)) {
      throw new ConflictException({
        message:
          'Las asignaturas vienen de la API institucional (ASIGNATURAS_FUENTE=api): se editan allá.',
      });
    }
    return this.fuente;
  }
}
