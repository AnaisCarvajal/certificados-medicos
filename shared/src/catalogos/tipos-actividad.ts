/** Tipos de actividad que se pueden justificar. Edita esta lista para cambiarlos. */
export const TIPOS_ACTIVIDAD = [
  'Cátedra',
  'Taller / Laboratorio',
  'Evaluación Sumativa 1',
  'Evaluación Sumativa 2',
  'Presentación',
] as const;

export type TipoActividad = (typeof TIPOS_ACTIVIDAD)[number];

/**
 * Motivos de inasistencia aceptados. Por ahora solo certificado médico; si a futuro se
 * vuelven a aceptar otros motivos, se agregan aquí y el schema los acepta automáticamente.
 */
export const MOTIVOS = ['CERTIFICADO_MEDICO'] as const;
export type Motivo = (typeof MOTIVOS)[number];

export const ETIQUETA_MOTIVO: Record<Motivo, string> = {
  CERTIFICADO_MEDICO: 'Motivos de salud (con certificado médico)',
};
