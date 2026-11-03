import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Pool, PoolClient } from 'pg';
import {
  type AsignaturaCatalogo,
  type Carrera,
  CatalogoAsignaturasSchema,
  type Coordinador,
  ListaCarrerasSchema,
} from '../contrato';

/** Una asignatura tal como se guarda: apunta a su carrera y a su coordinador/a. */
export interface AsignaturaRegistro {
  nrc: string;
  nombre: string;
  carrera: string;
  coordinadorId: string;
}

/** Todo el catálogo. Es chico (decenas o cientos de filas), así que se lee completo. */
export interface DatosCatalogo {
  carreras: Carrera[];
  coordinadores: Coordinador[];
  asignaturas: AsignaturaRegistro[];
}

/**
 * Carreras, coordinadores/as y asignaturas, normalizados: cada asignatura apunta a UN coordinador/a, así su
 * correo se escribe una sola vez. Mismo patrón que las justificaciones: una clase por BD, elegida en
 * asignaturas.module.ts según DB_DRIVER.
 * Las carreras no se editan desde la app (solo se leen); se cargan con la semilla o directo en la BD.
 */
export abstract class CatalogoRepositorio {
  abstract leer(): Promise<DatosCatalogo>;
  /** Crea o reemplaza (por id). */
  abstract guardarCoordinador(coordinador: Coordinador): Promise<void>;
  abstract eliminarCoordinador(id: string): Promise<boolean>;
  /** Crea o reemplaza (por NRC). */
  abstract guardarAsignatura(asignatura: AsignaturaRegistro): Promise<void>;
  abstract eliminarAsignatura(nrc: string): Promise<boolean>;
}

// ── Semilla ──────────────────────────────────────────────────────────────────────────────

/** Lee una lista de asignaturas "planas" (con nombre y correo del coordinador/a), p. ej. data/asignaturas.json. */
export async function leerCatalogo(ruta: string): Promise<AsignaturaCatalogo[]> {
  return CatalogoAsignaturasSchema.parse(JSON.parse(await readFile(ruta, 'utf8')));
}

export async function leerCarreras(ruta: string): Promise<Carrera[]> {
  return ListaCarrerasSchema.parse(JSON.parse(await readFile(ruta, 'utf8')));
}

/**
 * Convierte asignaturas "planas" al formato normalizado: un coordinador/a por correo (el mismo correo en
 * varias asignaturas = la misma persona). Lo usan la semilla y la migración del formato anterior.
 */
export function normalizarCatalogo(
  carreras: Carrera[],
  planas: AsignaturaCatalogo[],
): DatosCatalogo {
  const porCorreo = new Map<string, Coordinador>();
  const asignaturas = planas.map((a) => {
    const correo = a.coordinadorEmail.toLowerCase();
    let coordinador = porCorreo.get(correo);
    if (!coordinador) {
      coordinador = { id: randomUUID(), nombre: a.coordinador, correo };
      porCorreo.set(correo, coordinador);
    }
    return { nrc: a.nrc, nombre: a.nombre, carrera: a.carrera, coordinadorId: coordinador.id };
  });
  // Una asignatura con una carrera que no está en la lista no se pierde: se agrega la carrera con su código.
  const conocidas = new Set(carreras.map((c) => c.codigo));
  const faltantes = [...new Set(asignaturas.map((a) => a.carrera))]
    .filter((codigo) => !conocidas.has(codigo))
    .map((codigo) => ({ codigo, nombre: codigo }));
  return {
    carreras: [...carreras, ...faltantes],
    coordinadores: [...porCorreo.values()],
    asignaturas,
  };
}

const porNombre = <T extends { nombre: string }>(lista: T[]) =>
  lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

const copiar = (datos: DatosCatalogo): DatosCatalogo => structuredClone(datos);

// ── Memoria (tests) ──────────────────────────────────────────────────────────────────────

export class MemoriaCatalogoRepositorio extends CatalogoRepositorio {
  protected datos?: DatosCatalogo;

  constructor(private readonly semilla: () => Promise<DatosCatalogo>) {
    super();
  }

  async leer(): Promise<DatosCatalogo> {
    return copiar(await this.cargar());
  }

  async guardarCoordinador(coordinador: Coordinador): Promise<void> {
    const datos = await this.cargar();
    datos.coordinadores = [
      ...datos.coordinadores.filter((c) => c.id !== coordinador.id),
      { ...coordinador },
    ];
    await this.persistir();
  }

  async eliminarCoordinador(id: string): Promise<boolean> {
    const datos = await this.cargar();
    const antes = datos.coordinadores.length;
    datos.coordinadores = datos.coordinadores.filter((c) => c.id !== id);
    await this.persistir();
    return datos.coordinadores.length < antes;
  }

  async guardarAsignatura(asignatura: AsignaturaRegistro): Promise<void> {
    const datos = await this.cargar();
    datos.asignaturas = [
      ...datos.asignaturas.filter((a) => a.nrc !== asignatura.nrc),
      { ...asignatura },
    ];
    await this.persistir();
  }

  async eliminarAsignatura(nrc: string): Promise<boolean> {
    const datos = await this.cargar();
    const antes = datos.asignaturas.length;
    datos.asignaturas = datos.asignaturas.filter((a) => a.nrc !== nrc);
    await this.persistir();
    return datos.asignaturas.length < antes;
  }

  protected async cargar(): Promise<DatosCatalogo> {
    this.datos ??= await this.leerInicial();
    return this.datos;
  }

  protected leerInicial(): Promise<DatosCatalogo> {
    return this.semilla();
  }

  protected async persistir(): Promise<void> {}
}

// ── Archivo JSON (DB_DRIVER=json, desarrollo local) ──────────────────────────────────────

const VERSION_ARCHIVO = 2;

/**
 * data/asignaturas.db.json. Si no existe, parte con la semilla. Si tiene el formato anterior (v1: una lista
 * de asignaturas con el coordinador/a adentro), lo convierte solo. Escritura atómica y en cola.
 */
export class ArchivoCatalogoRepositorio extends MemoriaCatalogoRepositorio {
  private cola: Promise<void> = Promise.resolve();

  constructor(
    private readonly ruta: string,
    semilla: () => Promise<DatosCatalogo>,
  ) {
    super(semilla);
  }

  protected override async leerInicial(): Promise<DatosCatalogo> {
    let contenido: unknown;
    try {
      contenido = JSON.parse(await readFile(this.ruta, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
      return super.leerInicial();
    }
    if (Array.isArray(contenido)) {
      const semilla = await super.leerInicial();
      return normalizarCatalogo(semilla.carreras, CatalogoAsignaturasSchema.parse(contenido));
    }
    const { carreras, coordinadores, asignaturas } = contenido as DatosCatalogo;
    return { carreras, coordinadores, asignaturas };
  }

  protected override persistir(): Promise<void> {
    const datos = { version: VERSION_ARCHIVO, ...this.datos };
    this.cola = this.cola.then(async () => {
      await mkdir(dirname(this.ruta), { recursive: true });
      const temporal = `${this.ruta}.tmp`;
      await writeFile(temporal, JSON.stringify(datos, null, 2), 'utf8');
      await rename(temporal, this.ruta);
    });
    return this.cola;
  }
}

// ── PostgreSQL (DB_DRIVER=postgres) ──────────────────────────────────────────────────────

/**
 * Tablas `carreras`, `coordinadores` y `asignaturas` (con claves foráneas). Se crean solas al arrancar y,
 * SOLO al crearse, se llenan con la semilla: si después se borra algo, no reaparece.
 * Si encuentra la tabla `asignaturas` del formato anterior (coordinador/a dentro de una columna `datos`),
 * la migra conservando lo que se haya editado.
 */
export class PostgresCatalogoRepositorio extends CatalogoRepositorio {
  private preparado?: Promise<void>;

  constructor(
    private readonly pool: Pool,
    private readonly semilla: () => Promise<DatosCatalogo>,
  ) {
    super();
  }

  async leer(): Promise<DatosCatalogo> {
    await this.preparar();
    const [carreras, coordinadores, asignaturas] = await Promise.all([
      this.pool.query<Carrera>('SELECT codigo, nombre FROM carreras ORDER BY nombre'),
      this.pool.query<Coordinador>('SELECT id, nombre, correo FROM coordinadores'),
      this.pool.query<AsignaturaRegistro>(
        'SELECT nrc, nombre, carrera, coordinador_id AS "coordinadorId" FROM asignaturas',
      ),
    ]);
    return {
      carreras: carreras.rows,
      coordinadores: porNombre(coordinadores.rows),
      asignaturas: porNombre(asignaturas.rows),
    };
  }

  async guardarCoordinador(c: Coordinador): Promise<void> {
    await this.preparar();
    await insertarCoordinador(this.pool, c);
  }

  async eliminarCoordinador(id: string): Promise<boolean> {
    await this.preparar();
    const { rowCount } = await this.pool.query('DELETE FROM coordinadores WHERE id = $1', [id]);
    return (rowCount ?? 0) > 0;
  }

  async guardarAsignatura(a: AsignaturaRegistro): Promise<void> {
    await this.preparar();
    await insertarAsignatura(this.pool, a);
  }

  async eliminarAsignatura(nrc: string): Promise<boolean> {
    await this.preparar();
    const { rowCount } = await this.pool.query('DELETE FROM asignaturas WHERE nrc = $1', [nrc]);
    return (rowCount ?? 0) > 0;
  }

  private preparar(): Promise<void> {
    this.preparado ??= this.enTransaccion(async (cliente) => {
      // Evita que dos instancias que arrancan a la vez creen o migren las tablas dos veces.
      await cliente.query("SELECT pg_advisory_xact_lock(hashtext('catalogo'))");
      const existe = async (tabla: string) =>
        !!(
          await cliente.query<{ t: string | null }>('SELECT to_regclass($1)::text AS t', [tabla])
        ).rows[0]?.t;

      const habiaCarreras = await existe('carreras');
      const habiaAsignaturas = await existe('asignaturas');
      const formatoAnterior =
        habiaAsignaturas &&
        (
          await cliente.query(
            "SELECT 1 FROM information_schema.columns WHERE table_name = 'asignaturas' AND column_name = 'datos'",
          )
        ).rowCount === 1;

      await cliente.query(`
        CREATE TABLE IF NOT EXISTS carreras (
          codigo text PRIMARY KEY,
          nombre text NOT NULL
        );
        CREATE TABLE IF NOT EXISTS coordinadores (
          id     text PRIMARY KEY,
          nombre text NOT NULL,
          correo text NOT NULL UNIQUE
        );
      `);

      const semilla = !habiaCarreras || !habiaAsignaturas || formatoAnterior ? await this.semilla() : undefined;
      let datos: DatosCatalogo | undefined;
      if (formatoAnterior) {
        // v1 → v2: se rearma desde lo que había en la BD (no desde la semilla), para no perder ediciones.
        const { rows } = await cliente.query<{ datos: string }>('SELECT datos FROM asignaturas');
        datos = normalizarCatalogo(
          semilla!.carreras,
          CatalogoAsignaturasSchema.parse(rows.map((r) => JSON.parse(r.datos))),
        );
        // Todo ocurre en una transacción: si algo falla, el ROLLBACK deja la tabla anterior intacta.
        await cliente.query('DROP TABLE asignaturas');
      } else if (!habiaAsignaturas) {
        datos = semilla;
      }

      if (!habiaCarreras || datos) {
        for (const carrera of (datos ?? semilla!).carreras) {
          await cliente.query(
            'INSERT INTO carreras (codigo, nombre) VALUES ($1, $2) ON CONFLICT (codigo) DO NOTHING',
            [carrera.codigo, carrera.nombre],
          );
        }
      }

      await cliente.query(`
        CREATE TABLE IF NOT EXISTS asignaturas (
          nrc            text PRIMARY KEY,
          nombre         text NOT NULL,
          carrera        text NOT NULL REFERENCES carreras (codigo),
          coordinador_id text NOT NULL REFERENCES coordinadores (id)
        );
        CREATE INDEX IF NOT EXISTS asignaturas_carrera_idx ON asignaturas (carrera);
        CREATE INDEX IF NOT EXISTS asignaturas_coordinador_idx ON asignaturas (coordinador_id);
      `);

      if (datos) {
        for (const coordinador of datos.coordinadores) {
          await insertarCoordinador(cliente, coordinador);
        }
        for (const asignatura of datos.asignaturas) {
          await insertarAsignatura(cliente, asignatura);
        }
      }
    }).catch((error: unknown) => {
      this.preparado = undefined; // se reintenta en la siguiente consulta
      throw error;
    });
    return this.preparado;
  }

  private async enTransaccion(tarea: (cliente: PoolClient) => Promise<void>): Promise<void> {
    const cliente = await this.pool.connect();
    try {
      await cliente.query('BEGIN');
      await tarea(cliente);
      await cliente.query('COMMIT');
    } catch (error) {
      await cliente.query('ROLLBACK');
      throw error;
    } finally {
      cliente.release();
    }
  }
}

function insertarCoordinador(cliente: Pick<Pool, 'query'>, c: Coordinador) {
  return cliente.query(
    `INSERT INTO coordinadores (id, nombre, correo) VALUES ($1, $2, $3)
     ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, correo = EXCLUDED.correo`,
    [c.id, c.nombre, c.correo],
  );
}

function insertarAsignatura(cliente: Pick<Pool, 'query'>, a: AsignaturaRegistro) {
  return cliente.query(
    `INSERT INTO asignaturas (nrc, nombre, carrera, coordinador_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (nrc) DO UPDATE SET nombre = EXCLUDED.nombre, carrera = EXCLUDED.carrera,
       coordinador_id = EXCLUDED.coordinador_id`,
    [a.nrc, a.nombre, a.carrera, a.coordinadorId],
  );
}
