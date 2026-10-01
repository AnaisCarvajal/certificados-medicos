/** Utilidades de texto tolerantes a tildes, mayúsculas y pequeños errores de OCR. */

/** "Anaís  RODRÍGUEZ" → "anais rodriguez" (sin tildes, minúsculas, espacios simples). */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\S\n]+/g, ' ')
    .trim();
}

export function palabras(texto: string): string[] {
  return normalizarTexto(texto).match(/[a-z0-9]+/g) ?? [];
}

export function distanciaLevenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let anterior = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const actual = [i];
    for (let j = 1; j <= b.length; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      actual[j] = Math.min(
        anterior[j] + 1,
        actual[j - 1] + 1,
        anterior[j - 1] + costo,
      );
    }
    anterior = actual;
  }
  return anterior[b.length];
}

/** Errores tolerados según el largo de la palabra (el OCR suele confundir 1–2 letras). */
function toleranciaPara(palabra: string): number {
  if (palabra.length >= 9) return 2;
  if (palabra.length >= 5) return 1;
  return 0;
}

export function contienePalabraParecida(
  palabraBuscada: string,
  palabrasTexto: ReadonlySet<string>,
): boolean {
  if (palabrasTexto.has(palabraBuscada)) {
    return true;
  }
  const tolerancia = toleranciaPara(palabraBuscada);
  if (tolerancia === 0) {
    return false;
  }
  for (const candidata of palabrasTexto) {
    if (
      Math.abs(candidata.length - palabraBuscada.length) <= tolerancia &&
      distanciaLevenshtein(candidata, palabraBuscada) <= tolerancia
    ) {
      return true;
    }
  }
  return false;
}

const CONECTORES_NOMBRE = new Set([
  'de',
  'del',
  'la',
  'las',
  'los',
  'y',
  'e',
  'van',
  'von',
  'da',
  'dos',
  'do',
]);
const TITULOS = new Set([
  'dr',
  'dra',
  'doctor',
  'doctora',
  'sr',
  'sra',
  'srta',
  'lic',
  'ps',
  'klgo',
  'kgo',
  'tm',
]);

/** Palabras significativas de un nombre de persona (sin conectores ni títulos). */
export function partesNombre(nombre: string): string[] {
  return palabras(nombre).filter(
    (p) => p.length > 1 && !CONECTORES_NOMBRE.has(p) && !TITULOS.has(p),
  );
}

/**
 * ¿Aparece la persona en el texto? Exige al menos 2 partes del nombre (p. ej. nombre + apellido),
 * o todas si el nombre tiene menos de 2 partes.
 */
export function nombreAparece(
  nombre: string,
  palabrasTexto: ReadonlySet<string>,
): boolean {
  const partes = partesNombre(nombre);
  if (!partes.length) {
    return false;
  }
  const encontradas = partes.filter((parte) =>
    contienePalabraParecida(parte, palabrasTexto),
  ).length;
  return encontradas >= Math.min(2, partes.length);
}
