import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Dónde se guardan los PDF mientras están EN_REVISION. Se borran al aprobar o rechazar: contienen datos de salud.
 * Hoy en una carpeta local; para la nube (S3, Azure Blob, GCS) se crea otra implementación.
 */
export abstract class AlmacenDocumentos {
  /** Guarda el PDF y devuelve una referencia para leerlo después. */
  abstract guardar(id: string, pdf: Uint8Array): Promise<string>;
  abstract leer(referencia: string): Promise<Buffer>;
  abstract eliminar(referencia: string): Promise<void>;
}

export class CarpetaLocalAlmacenDocumentos extends AlmacenDocumentos {
  constructor(private readonly directorio: string) {
    super();
  }

  async guardar(id: string, pdf: Uint8Array): Promise<string> {
    await mkdir(this.directorio, { recursive: true });
    const referencia = `${id}.pdf`;
    await writeFile(this.ruta(referencia), pdf);
    return referencia;
  }

  leer(referencia: string): Promise<Buffer> {
    return readFile(this.ruta(referencia));
  }

  async eliminar(referencia: string): Promise<void> {
    await rm(this.ruta(referencia), { force: true });
  }

  private ruta(referencia: string): string {
    if (!/^[\w-]+\.pdf$/.test(referencia)) {
      throw new Error('Referencia de documento inválida');
    }
    return join(this.directorio, referencia);
  }
}
