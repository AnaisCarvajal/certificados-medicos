/**
 * Contrato compartido entre frontend (Angular) y backend (Nest).
 * Ambos importan desde aquí: mismos schemas, mismos tipos, mismos mensajes y catálogos.
 */
export * from './asignatura.schema';
export * from './catalogos/carreras';
export * from './catalogos/tipos-actividad';
export * from './documento';
export * from './fechas';
export * from './justificacion.schema';
export * from './resultado.schema';
export * from './rut';
