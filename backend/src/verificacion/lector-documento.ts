import { Logger, OnModuleDestroy } from '@nestjs/common';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Worker } from 'tesseract.js';
import type { Lectura } from './verificador';

/**
 * Lee el contenido de un PDF. Implementación por defecto: 100 % local y gratuita
 *   1) capa de texto del PDF (certificados digitales)            → unpdf / PDF.js
 *   2) si no hay texto (foto o escaneo), OCR en español           → tesseract.js
 *
 * Para usar otro motor (p. ej. un modelo de Hugging Face o un servicio OCR en la nube),
 * crea otra clase que extienda `LectorDocumento` y cámbiala en `verificacion.module.ts`.
 */
export abstract class LectorDocumento {
  /** Lee el PDF: primero la capa de texto y, si no alcanza, OCR. */
  abstract leer(pdf: Uint8Array): Promise<Lectura>;
  /** Fuerza OCR (útil para PDFs mixtos: plantilla digital + datos escritos a mano o pegados como imagen). */
  abstract leerConOcr(pdf: Uint8Array): Promise<Lectura>;
}

const MIN_LETRAS_CAPA_TEXTO = 60;

export class LectorPdfLocal extends LectorDocumento implements OnModuleDestroy {
  private readonly logger = new Logger(LectorPdfLocal.name);
  private worker?: Promise<Worker>;

  constructor(private readonly maxPaginasOcr: number) {
    super();
  }

  async leer(pdf: Uint8Array): Promise<Lectura> {
    const texto = await this.extraerCapaTexto(pdf);
    if ((texto.match(/\p{L}/gu) ?? []).length >= MIN_LETRAS_CAPA_TEXTO) {
      return { texto, metodo: 'texto', confianza: 100 };
    }
    return this.leerConOcr(pdf);
  }

  async leerConOcr(pdf: Uint8Array): Promise<Lectura> {
    const { getDocumentProxy, renderPageAsImage } = await import('unpdf');
    const documento = await getDocumentProxy(new Uint8Array(pdf));
    const paginas = Math.min(documento.numPages, this.maxPaginasOcr);
    const worker = await this.obtenerWorker();
    const textos: string[] = [];
    let sumaConfianza = 0;
    for (let pagina = 1; pagina <= paginas; pagina++) {
      const imagen = await renderPageAsImage(documento, pagina, {
        canvasImport: () => import('@napi-rs/canvas'),
        scale: 2.5,
      });
      const { data } = await worker.recognize(Buffer.from(imagen));
      textos.push(data.text);
      sumaConfianza += data.confidence;
    }
    await documento.loadingTask.destroy();
    return {
      texto: textos.join('\n'),
      metodo: paginas ? 'ocr' : 'ninguno',
      confianza: paginas ? Math.round(sumaConfianza / paginas) : 0,
    };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await (await this.worker).terminate();
    }
  }

  private async extraerCapaTexto(pdf: Uint8Array): Promise<string> {
    const { extractText, getDocumentProxy } = await import('unpdf');
    // Se pasa una copia: PDF.js puede "transferir" (vaciar) el buffer original.
    const documento = await getDocumentProxy(new Uint8Array(pdf));
    const { text } = await extractText(documento, { mergePages: true });
    await documento.loadingTask.destroy();
    return text;
  }

  /** Un solo worker de Tesseract reutilizado (cargarlo toma ~1 s). Idioma español, datos incluidos en node_modules. */
  private obtenerWorker(): Promise<Worker> {
    this.worker ??= (async () => {
      const { createWorker } = await import('tesseract.js');
      const espanol = await import('@tesseract.js-data/spa');
      const datos =
        'default' in espanol ? (espanol.default as typeof espanol) : espanol;
      const cachePath = join(tmpdir(), 'justificaciones-tesseract');
      await mkdir(cachePath, { recursive: true });
      this.logger.log('Cargando OCR (tesseract.js, español)…');
      return createWorker('spa', 1, {
        langPath: datos.langPath,
        gzip: datos.gzip,
        cachePath,
      });
    })();
    return this.worker;
  }
}
