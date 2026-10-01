/**
 * Reglas del documento de respaldo. El backend solo acepta PDF; el frontend convierte
 * a PDF las fotos/imágenes antes de subirlas (ver `CONVERTIBLES_A_PDF`).
 */
export const DOCUMENTO = {
  campo: 'documento',
  extension: '.pdf',
  mime: 'application/pdf',
  maxSizeMb: 10,
} as const;

/** Extensiones que el frontend convierte a PDF en el navegador antes de enviar. */
export const CONVERTIBLES_A_PDF = ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'] as const;

export const MAX_BYTES_DOCUMENTO = DOCUMENTO.maxSizeMb * 1024 * 1024;

export function extensionDe(nombreArchivo: string): string {
  const punto = nombreArchivo.lastIndexOf('.');
  return punto < 0 ? '' : nombreArchivo.slice(punto).toLowerCase();
}

export function esConvertibleAPdf(nombreArchivo: string): boolean {
  return (CONVERTIBLES_A_PDF as readonly string[]).includes(extensionDe(nombreArchivo));
}

/** Revisa la "firma" del archivo: todo PDF real empieza con "%PDF-". */
export function tieneFirmaPdf(bytes: Uint8Array): boolean {
  const firma = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  // Algunos generadores dejan basura antes de la cabecera; el estándar tolera hasta 1024 bytes.
  const limite = Math.min(bytes.length - firma.length, 1024);
  for (let inicio = 0; inicio <= limite; inicio++) {
    if (firma.every((byte, i) => bytes[inicio + i] === byte)) {
      return true;
    }
  }
  return false;
}

/**
 * Valida nombre y tamaño del archivo. Devuelve el mensaje de error o `null`.
 * (El contenido real se valida en el backend con `tieneFirmaPdf`.)
 */
export function validarDocumento(
  archivo: { name: string; size: number } | null | undefined,
): string | null {
  if (!archivo) {
    return MENSAJES_DOCUMENTO.requerido;
  }
  if (extensionDe(archivo.name) !== DOCUMENTO.extension) {
    return MENSAJES_DOCUMENTO.formato;
  }
  if (archivo.size > MAX_BYTES_DOCUMENTO) {
    return MENSAJES_DOCUMENTO.tamano;
  }
  if (archivo.size === 0) {
    return MENSAJES_DOCUMENTO.vacio;
  }
  return null;
}

export const MENSAJES_DOCUMENTO = {
  requerido: 'Adjunta tu certificado médico',
  formato:
    'Solo se aceptan archivos PDF (las fotos JPG, PNG o HEIC se convierten a PDF automáticamente)',
  tamano: `El archivo supera los ${DOCUMENTO.maxSizeMb} MB`,
  vacio: 'El archivo está vacío',
  noEsPdf: 'El archivo no es un PDF válido',
  conversion:
    'No pudimos convertir la imagen a PDF. Intenta con una foto JPG o PNG, o súbelo como PDF',
} as const;
