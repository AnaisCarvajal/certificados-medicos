import { Logger } from '@nestjs/common';
import { readFile, stat } from 'node:fs/promises';
import {
  type AsignaturaCatalogo,
  CatalogoAsignaturasSchema,
} from '../contrato';

/**
 * De dónde salen las asignaturas. Hoy: un archivo JSON local (`data/asignaturas.json`).
 * Mañana: la API institucional, cambiando ASIGNATURAS_FUENTE=api y ASIGNATURAS_API_URL en el .env.
 * Cualquier fuente debe entregar datos que cumplan `CatalogoAsignaturasSchema`.
 */
export abstract class FuenteAsignaturas {
  abstract listar(): Promise<AsignaturaCatalogo[]>;
}

export class ArchivoFuenteAsignaturas extends FuenteAsignaturas {
  private cache?: { mtimeMs: number; datos: AsignaturaCatalogo[] };

  constructor(private readonly ruta: string) {
    super();
  }

  async listar(): Promise<AsignaturaCatalogo[]> {
    // Se relee solo si el archivo cambió: puedes editarlo con el servidor corriendo.
    const { mtimeMs } = await stat(this.ruta);
    if (this.cache?.mtimeMs !== mtimeMs) {
      const contenido: unknown = JSON.parse(await readFile(this.ruta, 'utf8'));
      this.cache = {
        mtimeMs,
        datos: CatalogoAsignaturasSchema.parse(contenido),
      };
    }
    return this.cache.datos;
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
