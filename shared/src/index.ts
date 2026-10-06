/**
 * Contrato compartido entre frontend (Angular) y backend (Nest).
 * Ambos importan desde aquí: mismos schemas, mismos tipos, mismos mensajes y catálogos.
 */
export * from './admin.schema';
export * from './asignatura.schema';
export * from './catalogos/carreras';
export * from './catalogos/motivos';
export * from './documento';
export * from './fechas';
export * from './justificacion.schema';
export * from './resultado.schema';
export * from './rut';
