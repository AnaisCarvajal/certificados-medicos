/**
 * Motivos de inasistencia aceptados. Por ahora solo certificado médico; si a futuro se
 * vuelven a aceptar otros motivos, se agregan aquí y el schema los acepta automáticamente.
 *
 * (Ya no hay "tipo de actividad": una licencia cubre DÍAS COMPLETOS y todas las actividades
 * de esos días, para que nadie justifique la prueba de la mañana y asista a la de la tarde.)
 */
export const MOTIVOS = ['CERTIFICADO_MEDICO'] as const;
export type Motivo = (typeof MOTIVOS)[number];

export const ETIQUETA_MOTIVO: Record<Motivo, string> = {
  CERTIFICADO_MEDICO: 'Motivos de salud (con certificado médico)',
};
