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
  { codigo: 'Enfermería', nombre: 'ENF' },
  { codigo: 'Kinesiología', nombre: 'KIN' },
  { codigo: 'Nutrición', nombre: 'NUT' },
] as const satisfies readonly Carrera[];

export type CodigoCarrera = (typeof CARRERAS)[number]['codigo'];

export const CODIGOS_CARRERA = CARRERAS.map((carrera) => carrera.codigo) as [
  CodigoCarrera,
  ...CodigoCarrera[],
];
