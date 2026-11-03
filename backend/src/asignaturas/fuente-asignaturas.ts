import { Logger } from '@nestjs/common';
import {
  type AsignaturaCatalogo,
  CatalogoAsignaturasSchema,
} from '../contrato';
import { CatalogoRepositorio } from './catalogo.repositorio';

/**
 * De dónde salen las asignaturas "resueltas" (con nombre y correo de su coordinador/a), para el formulario,
 * para validar un envío y para avisar a coordinación.
 *  - Por defecto: el catálogo de la BD (tablas `asignaturas` + `coordinadores`), editable desde /admin.
 *  - ASIGNATURAS_FUENTE=api: la API institucional (solo lectura; se editan allá).
 * Las carreras salen siempre de la BD (ver CatalogoRepositorio).
 */
export abstract class FuenteAsignaturas {
  abstract listar(): Promise<AsignaturaCatalogo[]>;
}

/** Une cada asignatura de la BD con su coordinador/a. */
export class BdFuenteAsignaturas extends FuenteAsignaturas {
  constructor(private readonly repositorio: CatalogoRepositorio) {
    super();
  }

  async listar(): Promise<AsignaturaCatalogo[]> {
    const { asignaturas, coordinadores } = await this.repositorio.leer();
    const porId = new Map(coordinadores.map((c) => [c.id, c]));
    return asignaturas.flatMap((a) => {
      const coordinador = porId.get(a.coordinadorId);
      return coordinador
        ? [
            {
              nrc: a.nrc,
              nombre: a.nombre,
              carrera: a.carrera,
              coordinador: coordinador.nombre,
              coordinadorEmail: coordinador.correo,
            },
          ]
        : [];
    });
  }
}

export class ApiFuenteAsignaturas extends FuenteAsignaturas {
  private static readonly TTL_MS = 10 * 60 * 1000;
  private readonly logger = new Logger(ApiFuenteAsignaturas.name);
  private cache?: { expira: number; datos: AsignaturaCatalogo[] };

  constructor(
    private readonly url: string,
    private readonly token?: string,
  ) {
    super();
  }

  async listar(): Promise<AsignaturaCatalogo[]> {
    if (this.cache && this.cache.expira > Date.now()) {
      return this.cache.datos;
    }
    try {
      const respuesta = await fetch(this.url, {
        headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
        signal: AbortSignal.timeout(10_000),
      });
      if (!respuesta.ok) {
        throw new Error(`HTTP ${respuesta.status}`);
      }
      const datos = CatalogoAsignaturasSchema.parse(await respuesta.json());
      this.cache = { expira: Date.now() + ApiFuenteAsignaturas.TTL_MS, datos };
      return datos;
    } catch (error) {
      if (this.cache) {
        this.logger.warn(
          `No se pudo actualizar asignaturas (${String(error)}); se usa la copia anterior`,
        );
        return this.cache.datos;
      }
      throw error;
    }
  }
}
