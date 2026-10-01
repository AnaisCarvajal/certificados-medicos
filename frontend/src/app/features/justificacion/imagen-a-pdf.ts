import { DOCUMENTO, extensionDe } from '@shared';

const LADO_MAXIMO_PX = 2200; // suficiente para que el OCR lea bien, sin archivos gigantes
const CALIDAD_JPEG = 0.85;
const A4 = { ancho: 595.28, alto: 841.89 }; // puntos PDF
const MARGEN = 24;

/**
 * Convierte una foto (JPG, PNG, WEBP; HEIC en Safari) en un PDF de una página, en el navegador.
 * pdf-lib se carga solo cuando hace falta, para no aumentar el peso inicial del formulario.
 */
export async function imagenAPdf(imagen: File): Promise<File> {
  // createImageBitmap respeta la orientación EXIF de las fotos del celular.
  const bitmap = await createImageBitmap(imagen);
  const escala = Math.min(1, LADO_MAXIMO_PX / Math.max(bitmap.width, bitmap.height));
  const ancho = Math.round(bitmap.width * escala);
  const alto = Math.round(bitmap.height * escala);

  const canvas = document.createElement('canvas');
  canvas.width = ancho;
  canvas.height = alto;
  const contexto = canvas.getContext('2d');
  if (!contexto) {
    throw new Error('Canvas no disponible');
  }
  contexto.fillStyle = '#ffffff'; // fondo blanco para PNG con transparencia
  contexto.fillRect(0, 0, ancho, alto);
  contexto.drawImage(bitmap, 0, 0, ancho, alto);
  bitmap.close();

  const jpeg = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('No se pudo codificar la imagen'))),
      'image/jpeg',
      CALIDAD_JPEG,
    ),
  );

  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const imagenPdf = await pdf.embedJpg(await jpeg.arrayBuffer());
  const horizontal = ancho > alto;
  const pagina = horizontal ? pdf.addPage([A4.alto, A4.ancho]) : pdf.addPage([A4.ancho, A4.alto]);
  const ajuste = Math.min(
    (pagina.getWidth() - MARGEN * 2) / ancho,
    (pagina.getHeight() - MARGEN * 2) / alto,
  );
  const dibujo = { width: ancho * ajuste, height: alto * ajuste };
  pagina.drawImage(imagenPdf, {
    x: (pagina.getWidth() - dibujo.width) / 2,
    y: (pagina.getHeight() - dibujo.height) / 2,
    ...dibujo,
  });
  pdf.setTitle('Certificado médico');

  const bytes = await pdf.save();
  const extension = extensionDe(imagen.name);
  const nombre = `${imagen.name.slice(0, imagen.name.length - extension.length) || 'certificado'}${DOCUMENTO.extension}`;
  return new File([bytes as Uint8Array<ArrayBuffer>], nombre, { type: DOCUMENTO.mime });
}
