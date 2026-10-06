/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  CARRERAS — lista PROVISORIA. Edita este archivo para cambiarlas.
 *
 *  - `codigo` es lo que se envía al backend y se guarda en la BD (no lo cambies
 *    una vez que haya registros guardados con ese código).
 *  - `nombre` es lo que ve el estudiante en el formulario.
 *
 *  Frontend y backend importan esta misma lista, así que basta con editarla aquí.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface Carrera {
  readonly codigo: string;
  readonly nombre: string;
}

export const CARRERAS = [
  { codigo: 'ENF', nombre: 'Enfermería' },
  { codigo: 'KIN', nombre: 'Kinesiología' },
  { codigo: 'NUT', nombre: 'Nutrición' },
] as const satisfies readonly Carrera[];

export type CodigoCarrera = (typeof CARRERAS)[number]['codigo'];

export const CODIGOS_CARRERA = CARRERAS.map((carrera) => carrera.codigo) as [
  CodigoCarrera,
  ...CodigoCarrera[],
];

/** "ENF" → "Enfermería". Si el código no está en la lista, devuelve el código tal cual. */
export function nombreCarrera(codigo: string): string {
  return CARRERAS.find((carrera) => carrera.codigo === codigo)?.nombre ?? codigo;
}
