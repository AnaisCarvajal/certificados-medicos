import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  type Estado,
  type RegistroJustificacion,
  RegistroJustificacionSchema,
} from '../contrato';

/**
 * Acceso a la "BD". Hoy es un archivo JSON (`data/db.json`), suficiente para desarrollo local.
 * Para pasar a PostgreSQL/MySQL/Mongo, crea otra clase que extienda esta y cámbiala en
 * `justificaciones.module.ts` (o con DB_DRIVER). El resto del código no cambia.
 */
export abstract class JustificacionesRepositorio {
  abstract guardar(registro: RegistroJustificacion): Promise<void>;
  abstract buscarPorId(id: string): Promise<RegistroJustificacion | undefined>;
  abstract listar(filtro?: {
    estado?: Estado;
  }): Promise<RegistroJustificacion[]>;
  abstract buscarPorHashDocumento(
    sha256: string,
  ): Promise<RegistroJustificacion[]>;
  /** Borra una justificación. Devuelve false si no existía. */
  abstract eliminar(id: string): Promise<boolean>;
  /** Borra todas las justificaciones. Devuelve cuántas había. */
  abstract eliminarTodas(): Promise<number>;
}

export class MemoriaJustificacionesRepositorio extends JustificacionesRepositorio {
  protected registros = new Map<string, RegistroJustificacion>();

  async guardar(registro: RegistroJustificacion): Promise<void> {
    this.registros.set(registro.id, structuredClone(registro));
  }

  async buscarPorId(id: string): Promise<RegistroJustificacion | undefined> {
    const registro = this.registros.get(id);
    return registro && structuredClone(registro);
  }

  async listar(
    filtro: { estado?: Estado } = {},
  ): Promise<RegistroJustificacion[]> {
    return [...this.registros.values()]
      .filter((r) => !filtro.estado || r.estado === filtro.estado)
      .sort((a, b) => b.creadaEn.localeCompare(a.creadaEn))
      .map((r) => structuredClone(r));
  }

  async buscarPorHashDocumento(
    sha256: string,
  ): Promise<RegistroJustificacion[]> {
    return (await this.listar()).filter((r) => r.documento.sha256 === sha256);
  }

  async eliminar(id: string): Promise<boolean> {
    return this.registros.delete(id);
  }

  async eliminarTodas(): Promise<number> {
    const cantidad = this.registros.size;
    this.registros.clear();
    return cantidad;
  }
}

/**
 * Versión del formato de `db.json`. Sube cuando cambia la forma del registro.
 *  - 1: una asignatura y un tipo de actividad por justificación.
 *  - 2: varias asignaturas (cada una con su aviso), correo del estudiante y aceptaciones.
 */
const VERSION_BD = 2;

interface ArchivoBd {
  version: typeof VERSION_BD;
  justificaciones: RegistroJustificacion[];
}

/** Archivo JSON con escritura atómica (archivo temporal + rename) y escrituras en cola. */
export class ArchivoJsonJustificacionesRepositorio extends MemoriaJustificacionesRepositorio {
  private cargado?: Promise<void>;
  private cola: Promise<void> = Promise.resolve();

  constructor(private readonly ruta: string) {
    super();
  }

  override async guardar(registro: RegistroJustificacion): Promise<void> {
    await this.cargar();
    await super.guardar(registro);
    await this.persistir();
  }

  override async buscarPorId(id: string) {
    await this.cargar();
    return super.buscarPorId(id);
  }

  override async listar(filtro?: { estado?: Estado }) {
    await this.cargar();
    return super.listar(filtro);
  }

  override async eliminar(id: string): Promise<boolean> {
    await this.cargar();
    const eliminada = await super.eliminar(id);
    if (eliminada) {
      await this.persistir();
    }
    return eliminada;
  }

  override async eliminarTodas(): Promise<number> {
    await this.cargar();
    const cantidad = await super.eliminarTodas();
    await this.persistir();
    return cantidad;
  }

  private cargar(): Promise<void> {
    this.cargado ??= (async () => {
      try {
        const contenido = JSON.parse(await readFile(this.ruta, 'utf8')) as {
          version?: number;
          justificaciones?: unknown[];
        };
        if (contenido.version !== VERSION_BD) {
          // No se intenta convertir datos viejos a ciegas: se avisa claramente qué hacer.
          throw new Error(
            `${this.ruta} tiene el formato v${contenido.version ?? '?'} y esta versión usa v${VERSION_BD}. ` +
              'Si son datos de prueba, renombra o borra el archivo y se creará uno nuevo.',
          );
        }
        for (const registro of contenido.justificaciones ?? []) {
          const valido = RegistroJustificacionSchema.parse(registro);
          this.registros.set(valido.id, valido);
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw error;
        }
      }
    })();
    return this.cargado;
  }

  private persistir(): Promise<void> {
    const datos: ArchivoBd = {
      version: VERSION_BD,
      justificaciones: [...this.registros.values()],
    };
    this.cola = this.cola.then(async () => {
      await mkdir(dirname(this.ruta), { recursive: true });
      const temporal = `${this.ruta}.tmp`;
      await writeFile(temporal, JSON.stringify(datos, null, 2), 'utf8');
      await rename(temporal, this.ruta);
    });
    return this.cola;
  }
}
