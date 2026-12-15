/** Fechas en formato ISO "YYYY-MM-DD" (sin hora ni zona horaria). */

export function esFechaIsoValida(valor: string): boolean {
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (!coincidencia) {
    return false;
  }
  const [, anio, mes, dia] = coincidencia.map(Number);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return (
    fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia
  );
}

export function fechaIso(anio: number, mes: number, dia: number): string | null {
  const valor = `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  return esFechaIsoValida(valor) ? valor : null;
}

export function sumarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const resultado = new Date(Date.UTC(anio, mes - 1, dia + dias));
  return resultado.toISOString().slice(0, 10);
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round(
    (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000,
  );
}

/** "2026-09-10" → "10-09-2026" */
export function formatearFecha(fecha: string): string {
  const [anio, mes, dia] = fecha.split('-');
  return `${dia}-${mes}-${anio}`;
}

/** ¿Los rangos [desdeA, hastaA] y [desdeB, hastaB] comparten al menos un día? (`hasta` vacío = un solo día) */
export function rangosSeTraslapan(
  desdeA: string,
  hastaA: string | undefined,
  desdeB: string,
  hastaB: string | undefined,
): boolean {
  return desdeA <= (hastaB ?? desdeB) && desdeB <= (hastaA ?? desdeA);
}

export type EtapaLicencia = 'futura' | 'en-curso' | 'terminada';

/**
 * En qué etapa está una licencia respecto de `hoy` (todas en "YYYY-MM-DD").
 * Decide CUÁNDO se avisa a coordinación:
 *  - futura    → a las 08:00 del primer día de licencia
 *  - en-curso  → apenas se aprueba (para que no alcance a asistir a otra actividad ese mismo día)
 *  - terminada → a las 08:00 siguientes, como aviso retroactivo
 */
export function etapaLicencia(
  desde: string,
  hasta: string | undefined,
  hoy: string,
): EtapaLicencia {
  if (hoy < desde) {
    return 'futura';
  }
  return hoy <= (hasta ?? desde) ? 'en-curso' : 'terminada';
}

/**
 * Plazo para enviar una justificación: 48 horas (2 días) desde la inasistencia. El sistema no sabe qué
 * día había clases de cada asignatura, así que cuenta desde el ÚLTIMO día de licencia (el caso más
 * favorable para el estudiante). Si incluso así ya pasó el plazo, el envío está fuera de plazo con
 * seguridad; el resto (p. ej. una clase el primer día) lo revisa una persona.
 */
export const PLAZO_ENVIO_DIAS = 2;

/** Zona horaria del sistema: el "hoy" del plazo es el de Chile, no el del servidor ni el del navegador. */
export const ZONA_HORARIA = 'America/Santiago';

/** Fecha de hoy ("YYYY-MM-DD") en la zona horaria indicada. */
export function hoyEn(zonaHoraria: string = ZONA_HORARIA): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: zonaHoraria });
}

/** Último día en que se puede enviar la licencia (inclusive). */
export function fechaLimiteEnvio(
  desde: string,
  hasta: string | undefined,
  plazoDias: number = PLAZO_ENVIO_DIAS,
): string {
  return sumarDias(hasta || desde, plazoDias);
}

/** ¿Todavía se puede enviar? (las licencias futuras o en curso siempre están dentro de plazo) */
export function dentroDePlazo(
  desde: string,
  hasta: string | undefined,
  hoy: string,
  plazoDias: number = PLAZO_ENVIO_DIAS,
): boolean {
  return hoy <= fechaLimiteEnvio(desde, hasta, plazoDias);
}

export function mensajeFueraDePlazo(
  desde: string,
  hasta: string | undefined,
  plazoDias: number = PLAZO_ENVIO_DIAS,
): string {
  return (
    `Ya pasaron las ${plazoDias * 24} horas para justificar esta inasistencia: una licencia que terminó el ` +
    `${formatearFecha(hasta || desde)} se podía enviar hasta el ${formatearFecha(fechaLimiteEnvio(desde, hasta, plazoDias))}.`
  );
}
