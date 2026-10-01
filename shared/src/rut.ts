/**
 * Utilidades de RUT chileno. Las usan el frontend (validar y formatear mientras se escribe)
 * y el backend (normalizar antes de guardar), así que ambos lados aplican exactamente la misma regla.
 *
 * Formatos:
 *  - limpio:      "123456785"     (solo dígitos y K)
 *  - normalizado: "12345678-5"    (lo que se guarda en la BD)
 *  - formateado:  "12.345.678-5"  (lo que se muestra al usuario)
 */

export function limpiarRut(valor: string): string {
  return valor.replace(/[^0-9kK]/g, '').toUpperCase();
}

export function calcularDigitoVerificador(cuerpo: string): string {
  let suma = 0;
  let factor = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const resto = 11 - (suma % 11);
  return resto === 11 ? '0' : resto === 10 ? 'K' : String(resto);
}

export function esRutValido(valor: string): boolean {
  const rut = limpiarRut(valor);
  if (!/^\d{7,8}[0-9K]$/.test(rut)) {
    return false;
  }
  return calcularDigitoVerificador(rut.slice(0, -1)) === rut.slice(-1);
}

/** "12.345.678-5" | "12345678-5" | "123456785" → "12345678-5" */
export function normalizarRut(valor: string): string {
  const rut = limpiarRut(valor);
  return `${rut.slice(0, -1)}-${rut.slice(-1)}`;
}

/** "123456785" → "12.345.678-5" */
export function formatearRut(valor: string): string {
  const rut = limpiarRut(valor);
  const cuerpo = rut.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cuerpo}-${rut.slice(-1)}`;
}

/** Solo el cuerpo numérico, sin dígito verificador: "12345678-5" → "12345678" */
export function cuerpoRut(valor: string): string {
  return limpiarRut(valor).slice(0, -1);
}
