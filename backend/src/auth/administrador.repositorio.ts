import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Pool } from 'pg';
import { obtenerPool } from '../comun/postgres';
import type { Configuracion } from '../config/configuracion';

/** La cuenta del panel (/admin). Hay una sola; la contraseña existe solo como hash. */
export interface Administrador {
  usuario: string;
  claveHash: string;
  /** Cuándo se fijó la contraseña (ISO). */
  actualizadaEn: string;
}

/** Dónde se guarda la cuenta del panel: en la misma BD que todo lo demás (según DB_DRIVER). */
export abstract class AdministradorRepositorio {
  abstract obtener(): Promise<Administrador | null>;
  /** Crea o reemplaza la cuenta. */
  abstract guardar(administrador: Administrador): Promise<void>;
}

export class MemoriaAdministradorRepositorio extends AdministradorRepositorio {
  private administrador: Administrador | null = null;

  async obtener(): Promise<Administrador | null> {
    return this.administrador && { ...this.administrador };
  }

  async guardar(administrador: Administrador): Promise<void> {
    this.administrador = { ...administrador };
  }
}

/** DB_DRIVER=json: data/administrador.db.json (no se sube a git). */
export class ArchivoAdministradorRepositorio extends AdministradorRepositorio {
  constructor(private readonly ruta: string) {
    super();
  }

  async obtener(): Promise<Administrador | null> {
    try {
      return JSON.parse(await readFile(this.ruta, 'utf8')) as Administrador;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async guardar(administrador: Administrador): Promise<void> {
    await mkdir(dirname(this.ruta), { recursive: true });
    const temporal = `${this.ruta}.tmp`;
    await writeFile(temporal, JSON.stringify(administrador, null, 2), 'utf8');
    await rename(temporal, this.ruta);
  }
}

/** DB_DRIVER=postgres: tabla `administradores` (se crea sola). */
export class PostgresAdministradorRepositorio extends AdministradorRepositorio {
  private preparado?: Promise<unknown>;

  constructor(private readonly pool: Pool) {
    super();
  }

  async obtener(): Promise<Administrador | null> {
    await this.preparar();
    const { rows } = await this.pool.query<Administrador>(
      `SELECT usuario, clave_hash AS "claveHash", actualizada_en AS "actualizadaEn"
       FROM administradores ORDER BY usuario LIMIT 1`,
    );
    return rows[0] ?? null;
  }

  async guardar(a: Administrador): Promise<void> {
    await this.preparar();
    // Una sola cuenta: se reemplaza la que haya. Una sola sentencia, así es atómica.
    await this.pool.query(
      `WITH otras AS (DELETE FROM administradores WHERE usuario <> $1)
       INSERT INTO administradores (usuario, clave_hash, actualizada_en) VALUES ($1, $2, $3)
       ON CONFLICT (usuario) DO UPDATE SET clave_hash = EXCLUDED.clave_hash, actualizada_en = EXCLUDED.actualizada_en`,
      [a.usuario, a.claveHash, a.actualizadaEn],
    );
  }

  private preparar(): Promise<unknown> {
    this.preparado ??= this.pool
      .query(
        `CREATE TABLE IF NOT EXISTS administradores (
           usuario        text PRIMARY KEY,
           clave_hash     text NOT NULL,
           actualizada_en text NOT NULL
         )`,
      )
      .catch((error: unknown) => {
        this.preparado = undefined;
        throw error;
      });
    return this.preparado;
  }
}

export function crearAdministradorRepositorio({ db }: Configuracion): AdministradorRepositorio {
  switch (db.driver) {
    case 'postgres':
      return new PostgresAdministradorRepositorio(obtenerPool(db.url!, db.ssl));
    case 'memoria':
      return new MemoriaAdministradorRepositorio();
    default:
      return new ArchivoAdministradorRepositorio(join(dirname(db.archivo), 'administrador.db.json'));
  }
}
