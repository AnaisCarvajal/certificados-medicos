import { Pool } from 'pg';

/**
 * Conexión a PostgreSQL (BD provisoria). Una sola Pool por URL para toda la app.
 *
 * Las tablas usan tipos simples (text, bytea) y el registro completo se guarda como JSON en `datos`,
 * validado con el schema del contrato al leerlo. Así, cambiar a la BD de la universidad
 * (MySQL, SQL Server, Oracle…) es escribir otra clase que extienda `JustificacionesRepositorio`
 * con el mismo SQL casi sin cambios; el resto de la aplicación no se entera.
 */
const pools = new Map<string, Pool>();
const esquemas = new Map<Pool, Promise<void>>();

export function obtenerPool(url: string, ssl: boolean): Pool {
  let pool = pools.get(url);
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      // Bases administradas (Render, Neon, Supabase…) piden SSL desde fuera de su red.
      ssl: ssl ? { rejectUnauthorized: false } : undefined,
      max: 5,
    });
    pools.set(url, pool);
  }
  return pool;
}

/** Crea las tablas si no existen (migración mínima, idempotente). Se ejecuta una vez por Pool. */
export function prepararEsquema(pool: Pool): Promise<void> {
  let preparado = esquemas.get(pool);
  if (!preparado) {
    preparado = pool
      .query(
        `
        CREATE TABLE IF NOT EXISTS justificaciones (
          id          text PRIMARY KEY,
          rut         text NOT NULL,
          estado      text NOT NULL,
          fecha_desde text NOT NULL,
          fecha_hasta text,
          sha256      text NOT NULL,
          creada_en   text NOT NULL,
          datos       text NOT NULL
        );
        CREATE INDEX IF NOT EXISTS justificaciones_rut_idx ON justificaciones (rut);
        CREATE INDEX IF NOT EXISTS justificaciones_estado_idx ON justificaciones (estado);
        CREATE INDEX IF NOT EXISTS justificaciones_sha256_idx ON justificaciones (sha256);

        CREATE TABLE IF NOT EXISTS documentos (
          referencia text PRIMARY KEY,
          contenido  bytea NOT NULL,
          creado_en  text NOT NULL
        );
        `,
      )
      .then(() => undefined);
    // Si falla (BD caída al arrancar), se reintenta en la siguiente consulta.
    preparado.catch(() => esquemas.delete(pool));
    esquemas.set(pool, preparado);
  }
  return preparado;
}

export async function cerrarPools(): Promise<void> {
  await Promise.all([...pools.values()].map((pool) => pool.end()));
  pools.clear();
  esquemas.clear();
}
