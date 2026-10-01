import { Injectable } from '@nestjs/common';
import { type Asignatura, type AsignaturaCatalogo } from '../contrato';
import { FuenteAsignaturas } from './fuente-asignaturas';

@Injectable()
export class AsignaturasService {
  constructor(private readonly fuente: FuenteAsignaturas) {}

  /** Lista para el formulario: sin correos, ordenada por nombre. */
  async listarPublicas(): Promise<Asignatura[]> {
    const catalogo = await this.fuente.listar();
    return catalogo
      .map(({ nrc, nombre, coordinador }) => ({ nrc, nombre, coordinador }))
      .sort(
        (a, b) =>
          a.nombre.localeCompare(b.nombre, 'es') || a.nrc.localeCompare(b.nrc),
      );
  }

  async buscarPorNrc(nrc: string): Promise<AsignaturaCatalogo | undefined> {
    const catalogo = await this.fuente.listar();
    return catalogo.find((asignatura) => asignatura.nrc === nrc);
  }
}
