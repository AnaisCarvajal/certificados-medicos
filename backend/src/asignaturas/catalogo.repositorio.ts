import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Pool, PoolClient } from 'pg';
import { obtenerPool } from '../comun/postgres';
import type { Configuracion } from '../config/configuracion';
import {
  type AsignaturaEnCarrera,
  type AsignaturaPlana,
  type Carrera,
  conCodigo,
  type Coordinador,
  ListaAsignaturasPlanasSchema,
  ListaCarrerasSchema,
} from '../contrato';

/** Una asignatura tal como se guarda: su coordinador/a (o ninguno todavía) y las carreras donde se dicta. */
export interface AsignaturaRegistro {
  codigo: string;
  nombre: string;
  coordinadorId: string | null;
  carreras: AsignaturaEnCarrera[];
}

/** Todo el catálogo. Es chico (cientos de filas), así que se lee completo. */
export interface DatosCatalogo {
  carreras: Carrera[];
  coordinadores: Coordinador[];
  asignaturas: AsignaturaRegistro[];
}

/**
 * Carreras, coordinadores/as y asignaturas, normalizados: cada asignatura apunta a UN coordinador/a (su correo se
 * escribe una sola vez) y puede estar en varias carreras. Mismo patrón que las justificaciones: una clase por BD,
 * elegida en asignaturas.module.ts según DB_DRIVER.
 * Las carreras no se editan desde la app (solo se leen); se cargan con la semilla o directo en la BD.
 */
export abstract class CatalogoRepositorio {
  abstract leer(): Promise<DatosCatalogo>;
  /** Crea o reemplaza (por id). */
  abstract guardarCoordinador(coordinador: Coordinador): Promise<void>;
  abstract eliminarCoordinador(id: string): Promise<boolean>;
  /** Crea o reemplaza (por código), incluidas sus carreras. Varias a la vez, todo o nada (sincronización). */
  abstract guardarAsignaturas(asignaturas: AsignaturaRegistro[]): Promise<void>;
  abstract eliminarAsignatura(codigo: string): Promise<boolean>;
}

/** El repositorio que corresponde a DB_DRIVER (lo usan el módulo de Nest y los scripts de consola). */
export function crearCatalogoRepositorio({ asignaturas, db }: Configuracion): CatalogoRepositorio {
  // Lista inicial (versionada) con que se llena la BD la primera vez.
  const semilla = async () =>
    normalizarCatalogo(
      await leerCarreras(asignaturas.archivoCarreras),
      await leerCatalogo(asignaturas.archivo),
    );
  switch (db.driver) {
    case 'postgres':
      return new PostgresCatalogoRepositorio(obtenerPool(db.url!, db.ssl), semilla);
    case 'memoria':
      return new MemoriaCatalogoRepositorio(semilla);
    default:
      return new ArchivoCatalogoRepositorio(asignaturas.archivoBd, semilla);
  }
}

// ── Semilla y formatos anteriores ────────────────────────────────────────────────────────

/** Lee la lista inicial de asignaturas (formato plano), p. ej. data/asignaturas.json. */
export async function leerCatalogo(ruta: string): Promise<AsignaturaPlana[]> {
  return ListaAsignaturasPlanasSchema.parse(JSON.parse(await readFile(ruta, 'utf8')));
}

export async function leerCarreras(ruta: string): Promise<Carrera[]> {
  return ListaCarrerasSchema.parse(JSON.parse(await readFile(ruta, 'utf8')));
}

/**
 * Convierte asignaturas "planas" (una carrera y el coordinador/a escrito adentro) al formato normalizado:
 * un coordinador/a por correo (el mismo correo en varias asignaturas = la misma persona). Lo usan la semilla
 * y la migración de la v1.
 */
export function normalizarCatalogo(carreras: Carrera[], planas: AsignaturaPlana[]): DatosCatalogo {
  const porCorreo = new Map<string, Coordinador>();
  const asignaturas = planas.map((a): AsignaturaRegistro => {
    const correo = a.coordinadorEmail.toLowerCase();
    let coordinador = porCorreo.get(correo);
    if (!coordinador) {
      coordinador = { id: randomUUID(), nombre: a.coordinador, correo };
      porCorreo.set(correo, coordinador);
    }
    return {
      codigo: a.codigo,
      nombre: a.nombre,
      coordinadorId: coordinador.id,
      carreras: [{ carrera: a.carrera, semestre: null }],
    };
  });
  return {
    carreras: conCarrerasFaltantes(carreras, asignaturas),
    coordinadores: [...porCorreo.values()],
    asignaturas,
  };
}

/** Una asignatura con una carrera que no está en la lista no se pierde: se agrega la carrera con su código. */
function conCarrerasFaltantes(carreras: Carrera[], asignaturas: AsignaturaRegistro[]): Carrera[] {
  const conocidas = new Set(carreras.map((c) => c.codigo));
  const faltantes = [...new Set(asignaturas.flatMap((a) => a.carreras.map((c) => c.carrera)))]
    .filter((codigo) => !conocidas.has(codigo))
    .map((codigo) => ({ codigo, nombre: codigo }));
  return [...carreras, ...faltantes];
}

/** Archivos JSON v2/v3: `nrc` → `codigo` y una sola `carrera` → lista de carreras. */
function asignaturaDeArchivoAnterior(valor: unknown): AsignaturaRegistro {
  const a = conCodigo(valor) as AsignaturaRegistro & { carrera?: string };
  if (Array.isArray(a.carreras)) {
    return a;
  }
  const { carrera, ...resto } = a;
  return { ...resto, coordinadorId: a.coordinadorId ?? null, carreras: [{ carrera: carrera!, semestre: null }] };
}

/** Completa el código de Banner de las carreras que no lo tienen (BD o archivo de antes de la integración). */
function conCodigosBanner(carreras: Carrera[], semilla: Carrera[]): Carrera[] {
  return carreras.map((c) => ({
    ...c,
    codigoBanner: c.codigoBanner ?? semilla.find((s) => s.codigo === c.codigo)?.codigoBanner,
  }));
}

const porNombre = <T extends { nombre: string }>(lista: T[]) =>
  lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

// ── Memoria (tests) ──────────────────────────────────────────────────────────────────────

export class MemoriaCatalogoRepositorio extends CatalogoRepositorio {
  protected datos?: DatosCatalogo;

  constructor(protected readonly semilla: () => Promise<DatosCatalogo>) {
    super();
  }

  async leer(): Promise<DatosCatalogo> {
    return structuredClone(await this.cargar());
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

  async guardarAsignaturas(asignaturas: AsignaturaRegistro[]): Promise<void> {
    const datos = await this.cargar();
    const codigos = new Set(asignaturas.map((a) => a.codigo));
    datos.asignaturas = porNombre([
      ...datos.asignaturas.filter((a) => !codigos.has(a.codigo)),
      ...structuredClone(asignaturas),
    ]);
    await this.persistir();
  }

  async eliminarAsignatura(codigo: string): Promise<boolean> {
    const datos = await this.cargar();
    const antes = datos.asignaturas.length;
    datos.asignaturas = datos.asignaturas.filter((a) => a.codigo !== codigo);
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

const VERSION_ARCHIVO = 4;

/**
 * data/asignaturas.db.json. Si no existe, parte con la semilla. Convierte solos los formatos anteriores
 * (v1: lista plana; v2/v3: una carrera por asignatura). Escritura atómica y en cola.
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
    const semilla = await this.semilla();
    if (Array.isArray(contenido)) {
      return normalizarCatalogo(
        semilla.carreras,
        ListaAsignaturasPlanasSchema.parse(contenido.map(conCodigo)),
      );
    }
    const { carreras, coordinadores, asignaturas } = contenido as DatosCatalogo;
    return {
      carreras: conCodigosBanner(carreras, semilla.carreras),
      coordinadores,
      asignaturas: (asignaturas as unknown[]).map(asignaturaDeArchivoAnterior),
    };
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
 * Tablas (con claves foráneas):
 *   carreras            (codigo PK, nombre, codigo_banner)
 *   coordinadores       (id PK, nombre, correo ÚNICO)
 *   asignaturas         (codigo PK, nombre, coordinador_id → coordinadores, puede ser NULL)
 *   asignatura_carreras (asignatura → asignaturas, carrera → carreras, semestre)
 * Se crean solas al arrancar y, SOLO al crearse, se llenan con la semilla: si después se borra algo, no reaparece.
 * Migra solas las versiones anteriores, conservando lo que se haya editado:
 *  - v1: coordinador/a dentro de una columna JSON `datos` → tablas normalizadas.
 *  - v2: la asignatura se identificaba por `nrc` → columna `codigo`.
 *  - v3: una sola `carrera` por asignatura y coordinador/a obligatorio → `asignatura_carreras`, coordinador opcional.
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
    const [carreras, coordinadores, asignaturas, relaciones] = await Promise.all([
      this.pool.query<{ codigo: string; nombre: string; codigoBanner: string | null }>(
        'SELECT codigo, nombre, codigo_banner AS "codigoBanner" FROM carreras ORDER BY nombre',
      ),
      this.pool.query<Coordinador>('SELECT id, nombre, correo FROM coordinadores'),
      this.pool.query<{ codigo: string; nombre: string; coordinadorId: string | null }>(
        'SELECT codigo, nombre, coordinador_id AS "coordinadorId" FROM asignaturas',
      ),
      this.pool.query<{ asignatura: string; carrera: string; semestre: number | null }>(
        'SELECT asignatura, carrera, semestre FROM asignatura_carreras ORDER BY carrera',
      ),
    ]);
    const enCarreras = new Map<string, AsignaturaEnCarrera[]>();
    for (const r of relaciones.rows) {
      enCarreras.set(r.asignatura, [
        ...(enCarreras.get(r.asignatura) ?? []),
        { carrera: r.carrera, semestre: r.semestre },
      ]);
    }
    return {
      carreras: carreras.rows.map(({ codigoBanner, ...c }) =>
        codigoBanner ? { ...c, codigoBanner } : c,
      ),
      coordinadores: porNombre(coordinadores.rows),
      asignaturas: porNombre(
        asignaturas.rows.map((a) => ({ ...a, carreras: enCarreras.get(a.codigo) ?? [] })),
      ),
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

  async guardarAsignaturas(asignaturas: AsignaturaRegistro[]): Promise<void> {
    await this.preparar();
    await this.enTransaccion(async (cliente) => {
      for (const asignatura of asignaturas) {
        await insertarAsignatura(cliente, asignatura);
      }
    });
  }

  async eliminarAsignatura(codigo: string): Promise<boolean> {
    await this.preparar();
    // Sus filas en asignatura_carreras se borran solas (ON DELETE CASCADE).
    const { rowCount } = await this.pool.query('DELETE FROM asignaturas WHERE codigo = $1', [codigo]);
    return (rowCount ?? 0) > 0;
  }

  private preparar(): Promise<void> {
    this.preparado ??= this.enTransaccion(async (cliente) => {
      // Evita que dos instancias que arrancan a la vez creen o migren las tablas dos veces.
      await cliente.query("SELECT pg_advisory_xact_lock(hashtext('catalogo'))");
      const existe = async (tabla: string) =>
        !!(await cliente.query<{ t: string | null }>('SELECT to_regclass($1)::text AS t', [tabla]))
          .rows[0]?.t;
      const tieneColumna = async (tabla: string, columna: string) =>
        (
          await cliente.query(
            'SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2',
            [tabla, columna],
          )
        ).rowCount === 1;

      const semilla = await this.semilla();
      const habiaCarreras = await existe('carreras');
      const habiaAsignaturas = await existe('asignaturas');
      const v1 = habiaAsignaturas && (await tieneColumna('asignaturas', 'datos'));

      if (habiaAsignaturas && !v1 && (await tieneColumna('asignaturas', 'nrc'))) {
        // v2 → v3: mismos datos; solo cambia el nombre del identificador.
        await cliente.query('ALTER TABLE asignaturas RENAME COLUMN nrc TO codigo');
      }

      await cliente.query(`
        CREATE TABLE IF NOT EXISTS carreras (
          codigo        text PRIMARY KEY,
          nombre        text NOT NULL,
          codigo_banner text UNIQUE
        );
        ALTER TABLE carreras ADD COLUMN IF NOT EXISTS codigo_banner text UNIQUE;
        CREATE TABLE IF NOT EXISTS coordinadores (
          id     text PRIMARY KEY,
          nombre text NOT NULL,
          correo text NOT NULL UNIQUE
        );
      `);

      let datos: DatosCatalogo | undefined;
      if (v1) {
        // v1 → actual: se rearma desde lo que había en la BD (no desde la semilla), para no perder ediciones.
        const { rows } = await cliente.query<{ datos: string }>('SELECT datos FROM asignaturas');
        datos = normalizarCatalogo(
          semilla.carreras,
          ListaAsignaturasPlanasSchema.parse(rows.map((r) => conCodigo(JSON.parse(r.datos)))),
        );
        // Todo ocurre en una transacción: si algo falla, el ROLLBACK deja la tabla anterior intacta.
        await cliente.query('DROP TABLE asignaturas');
      } else if (!habiaAsignaturas) {
        datos = semilla;
      }

      if (!habiaCarreras || datos) {
        for (const carrera of (datos ?? semilla).carreras) {
          await cliente.query(
            'INSERT INTO carreras (codigo, nombre) VALUES ($1, $2) ON CONFLICT (codigo) DO NOTHING',
            [carrera.codigo, carrera.nombre],
          );
        }
      }
      // El código de Banner de cada carrera (solo si todavía no tiene uno: se puede cambiar en la BD).
      for (const carrera of semilla.carreras.filter((c) => c.codigoBanner)) {
        await cliente.query(
          'UPDATE carreras SET codigo_banner = $2 WHERE codigo = $1 AND codigo_banner IS NULL',
          [carrera.codigo, carrera.codigoBanner],
        );
      }

      if (habiaAsignaturas && !v1 && (await tieneColumna('asignaturas', 'carrera'))) {
        // v3 → v4: la carrera pasa a asignatura_carreras y el coordinador/a deja de ser obligatorio.
        await cliente.query(`
          CREATE TABLE asignatura_carreras (
            asignatura text NOT NULL REFERENCES asignaturas (codigo) ON DELETE CASCADE,
            carrera    text NOT NULL REFERENCES carreras (codigo),
            semestre   integer,
            PRIMARY KEY (asignatura, carrera)
          );
          INSERT INTO asignatura_carreras (asignatura, carrera) SELECT codigo, carrera FROM asignaturas;
          ALTER TABLE asignaturas DROP COLUMN carrera;
          ALTER TABLE asignaturas ALTER COLUMN coordinador_id DROP NOT NULL;
        `);
      }

      await cliente.query(`
        CREATE TABLE IF NOT EXISTS asignaturas (
          codigo         text PRIMARY KEY,
          nombre         text NOT NULL,
          coordinador_id text REFERENCES coordinadores (id)
        );
        CREATE INDEX IF NOT EXISTS asignaturas_coordinador_idx ON asignaturas (coordinador_id);
        CREATE TABLE IF NOT EXISTS asignatura_carreras (
          asignatura text NOT NULL REFERENCES asignaturas (codigo) ON DELETE CASCADE,
          carrera    text NOT NULL REFERENCES carreras (codigo),
          semestre   integer,
          PRIMARY KEY (asignatura, carrera)
        );
        CREATE INDEX IF NOT EXISTS asignatura_carreras_carrera_idx ON asignatura_carreras (carrera);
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

/** Crea o reemplaza la asignatura y deja sus carreras exactamente como vienen. */
async function insertarAsignatura(cliente: Pick<Pool, 'query'>, a: AsignaturaRegistro) {
  await cliente.query(
    `INSERT INTO asignaturas (codigo, nombre, coordinador_id) VALUES ($1, $2, $3)
     ON CONFLICT (codigo) DO UPDATE SET nombre = EXCLUDED.nombre, coordinador_id = EXCLUDED.coordinador_id`,
    [a.codigo, a.nombre, a.coordinadorId],
  );
  await cliente.query('DELETE FROM asignatura_carreras WHERE asignatura = $1', [a.codigo]);
  for (const c of a.carreras) {
    await cliente.query(
      'INSERT INTO asignatura_carreras (asignatura, carrera, semestre) VALUES ($1, $2, $3)',
      [a.codigo, c.carrera, c.semestre],
    );
  }
}
