import { Logger } from '@nestjs/common';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { type Pool } from 'pg';
import {
  type AsignaturaCatalogo,
  AsignaturaCatalogoSchema,
  CatalogoAsignaturasSchema,
} from '../contrato';

/**
 * De dónde salen las asignaturas (con el correo de cada coordinador/a, para los avisos).
 *  - Por defecto: un catálogo EDITABLE desde /admin, guardado en la misma BD que las justificaciones
 *    (tabla `asignaturas` en PostgreSQL, o `data/asignaturas.db.json` en local). La primera vez se llena
 *    con `data/asignaturas.json` (la lista inicial versionada).
 *  - ASIGNATURAS_FUENTE=api: la API institucional (solo lectura; se editan allá).
 * Cualquier fuente debe entregar datos que cumplan `CatalogoAsignaturasSchema`.
 */
export abstract class FuenteAsignaturas {
  abstract listar(): Promise<AsignaturaCatalogo[]>;
}

/** Fuente que se puede editar desde el panel. */
export abstract class CatalogoEditable extends FuenteAsignaturas {
  /** Crea o reemplaza la asignatura con ese NRC. */
  abstract guardar(asignatura: AsignaturaCatalogo): Promise<void>;
  /** Devuelve false si no existía. */
  abstract eliminar(nrc: string): Promise<boolean>;
}

/** Lee una lista de asignaturas desde un archivo JSON (la semilla `data/asignaturas.json`, por ejemplo). */
export async function leerCatalogo(ruta: string): Promise<AsignaturaCatalogo[]> {
  const contenido: unknown = JSON.parse(await readFile(ruta, 'utf8'));
  return CatalogoAsignaturasSchema.parse(contenido);
}

const ordenar = (lista: AsignaturaCatalogo[]) =>
  lista.sort(
    (a, b) =>
      a.nombre.localeCompare(b.nombre, 'es') || a.nrc.localeCompare(b.nrc),
  );

/** En memoria (tests). Parte con la semilla. */
export class MemoriaCatalogoAsignaturas extends CatalogoEditable {
  protected asignaturas?: Map<string, AsignaturaCatalogo>;

  constructor(private readonly semilla: () => Promise<AsignaturaCatalogo[]>) {
    super();
  }

  async listar(): Promise<AsignaturaCatalogo[]> {
    return ordenar([...(await this.cargar()).values()].map((a) => ({ ...a })));
  }

  async guardar(asignatura: AsignaturaCatalogo): Promise<void> {
    (await this.cargar()).set(asignatura.nrc, { ...asignatura });
    await this.persistir();
  }

  async eliminar(nrc: string): Promise<boolean> {
    const eliminada = (await this.cargar()).delete(nrc);
    if (eliminada) {
      await this.persistir();
    }
    return eliminada;
  }

  protected async cargar(): Promise<Map<string, AsignaturaCatalogo>> {
    this.asignaturas ??= new Map(
      (await this.leerInicial()).map((a) => [a.nrc, a]),
    );
    return this.asignaturas;
  }

  protected leerInicial(): Promise<AsignaturaCatalogo[]> {
    return this.semilla();
  }

  protected async persistir(): Promise<void> {}
}

/** Archivo JSON local (DB_DRIVER=json). Si no existe, parte con la semilla. Escritura atómica y en cola. */
export class ArchivoCatalogoAsignaturas extends MemoriaCatalogoAsignaturas {
  private cola: Promise<void> = Promise.resolve();

  constructor(
    private readonly ruta: string,
    semilla: () => Promise<AsignaturaCatalogo[]>,
  ) {
    super(semilla);
  }

  protected override async leerInicial(): Promise<AsignaturaCatalogo[]> {
    try {
      return await leerCatalogo(this.ruta);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
      return super.leerInicial();
    }
  }

  protected override persistir(): Promise<void> {
    const datos = ordenar([...(this.asignaturas?.values() ?? [])]);
    this.cola = this.cola.then(async () => {
      await mkdir(dirname(this.ruta), { recursive: true });
      const temporal = `${this.ruta}.tmp`;
      await writeFile(temporal, JSON.stringify(datos, null, 2), 'utf8');
      await rename(temporal, this.ruta);
    });
    return this.cola;
  }
}

/**
 * Tabla `asignaturas` en PostgreSQL (DB_DRIVER=postgres). Se crea sola al arrancar y, SOLO cuando se crea,
 * se llena con la semilla: si después se borran todas desde el panel, no reaparecen.
 */
export class PostgresCatalogoAsignaturas extends CatalogoEditable {
  private preparado?: Promise<void>;

  constructor(
    private readonly pool: Pool,
    private readonly semilla: () => Promise<AsignaturaCatalogo[]>,
  ) {
    super();
  }

  async listar(): Promise<AsignaturaCatalogo[]> {
    await this.preparar();
    const { rows } = await this.pool.query<{ datos: string }>(
      'SELECT datos FROM asignaturas',
    );
    return ordenar(
      rows.map(({ datos }) =>
        AsignaturaCatalogoSchema.parse(JSON.parse(datos)),
      ),
    );
  }

  async guardar(asignatura: AsignaturaCatalogo): Promise<void> {
    await this.preparar();
    await this.insertar(this.pool, asignatura);
  }

  async eliminar(nrc: string): Promise<boolean> {
    await this.preparar();
    const { rowCount } = await this.pool.query(
      'DELETE FROM asignaturas WHERE nrc = $1',
      [nrc],
    );
    return (rowCount ?? 0) > 0;
  }

  private async insertar(
    cliente: Pick<Pool, 'query'>,
    asignatura: AsignaturaCatalogo,
  ): Promise<void> {
    await cliente.query(
      `INSERT INTO asignaturas (nrc, carrera, datos) VALUES ($1, $2, $3)
       ON CONFLICT (nrc) DO UPDATE SET carrera = EXCLUDED.carrera, datos = EXCLUDED.datos`,
      [asignatura.nrc, asignatura.carrera, JSON.stringify(asignatura)],
    );
  }

  private preparar(): Promise<void> {
    this.preparado ??= (async () => {
      const cliente = await this.pool.connect();
      try {
        await cliente.query('BEGIN');
        // Evita que dos instancias que arrancan a la vez creen y llenen la tabla dos veces.
        await cliente.query(
          "SELECT pg_advisory_xact_lock(hashtext('asignaturas'))",
        );
        const { rows } = await cliente.query<{ existe: string | null }>(
          "SELECT to_regclass('asignaturas')::text AS existe",
        );
        if (!rows[0]?.existe) {
          await cliente.query(`
            CREATE TABLE asignaturas (
              nrc     text PRIMARY KEY,
              carrera text NOT NULL,
              datos   text NOT NULL
            );
            CREATE INDEX asignaturas_carrera_idx ON asignaturas (carrera);
          `);
          for (const asignatura of await this.semilla()) {
            await this.insertar(cliente, asignatura);
          }
        }
        await cliente.query('COMMIT');
      } catch (error) {
        await cliente.query('ROLLBACK');
        this.preparado = undefined; // se reintenta en la siguiente consulta
        throw error;
      } finally {
        cliente.release();
      }
    })();
    return this.preparado;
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
