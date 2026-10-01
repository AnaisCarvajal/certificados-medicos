import { z } from 'zod';
import { AsignaturaCatalogoSchema } from './asignatura.schema';
import { CODIGOS_CARRERA } from './catalogos/carreras';
import { MOTIVOS, TIPOS_ACTIVIDAD } from './catalogos/tipos-actividad';

export const ESTADOS = ['APROBADA', 'EN_REVISION', 'RECHAZADA'] as const;
export const EstadoSchema = z.enum(ESTADOS, {
  error: 'Estado inválido: usa APROBADA, EN_REVISION o RECHAZADA',
});
export type Estado = z.infer<typeof EstadoSchema>;

/** Respuesta de `POST /api/justificaciones` al estudiante. */
export const ResultadoJustificacionSchema = z.object({
  id: z.string(),
  estado: EstadoSchema,
  /** Mensajes para el estudiante (p. ej. qué le falta al certificado). Nunca incluyen el diagnóstico. */
  observaciones: z.array(z.string()),
  creadaEn: z.string(),
});
export type ResultadoJustificacion = z.infer<typeof ResultadoJustificacionSchema>;

/** Respuesta 400 del backend: `{ message, errores: { campo: mensaje } }`. */
export const ErrorValidacionSchema = z.object({
  message: z.string(),
  errores: z.record(z.string(), z.string()).default({}),
});
export type ErrorValidacion = z.infer<typeof ErrorValidacionSchema>;

export const CRITERIOS = [
  'nombreAlumno',
  'rutAlumno',
  'profesional',
  'fechas',
  'documentoMedico',
] as const;
export type Criterio = (typeof CRITERIOS)[number];

export const VerificacionSchema = z.object({
  /** "texto": el PDF traía texto; "ocr": se leyó la imagen; "ninguno": no se pudo leer. */
  metodo: z.enum(['texto', 'ocr', 'ninguno']),
  /** 0–100. Para PDFs con texto es 100. */
  confianza: z.number().min(0).max(100),
  legible: z.boolean(),
  criterios: z.record(z.enum(CRITERIOS), z.boolean()),
  fechasEncontradas: z.array(z.string()),
});
export type Verificacion = z.infer<typeof VerificacionSchema>;

/**
 * Registro guardado en la BD. NO guarda el texto del certificado ni el diagnóstico:
 * solo los datos del formulario y el resultado de cada criterio.
 */
export const RegistroJustificacionSchema = z.object({
  id: z.string(),
  creadaEn: z.string(),
  actualizadaEn: z.string(),
  estado: EstadoSchema,
  motivo: z.enum(MOTIVOS),
  alumno: z.object({ nombreCompleto: z.string(), rut: z.string() }),
  carrera: z.enum(CODIGOS_CARRERA),
  asignatura: AsignaturaCatalogoSchema,
  tipoActividad: z.enum(TIPOS_ACTIVIDAD),
  fechaDesde: z.string(),
  fechaHasta: z.string().optional(),
  nombreProfesional: z.string(),
  verificacion: VerificacionSchema,
  documento: z.object({
    sha256: z.string(),
    bytes: z.number(),
    /** Solo existe mientras la justificación está EN_REVISION (para que la persona revisora lo vea). */
    archivo: z.string().optional(),
  }),
  /** Lo que se le dijo al estudiante. */
  observaciones: z.array(z.string()),
  /** Notas solo para la persona revisora (p. ej. documento repetido). */
  notasInternas: z.array(z.string()),
  revision: z
    .object({
      revisadaEn: z.string(),
      decision: z.enum(['APROBADA', 'RECHAZADA']),
      comentario: z.string().optional(),
    })
    .optional(),
  notificacion: z.object({ enviada: z.boolean(), enviadaEn: z.string().optional() }),
});
export type RegistroJustificacion = z.infer<typeof RegistroJustificacionSchema>;

/** Body de `PATCH /api/admin/justificaciones/:id/revision`. */
export const RevisionSchema = z.object({
  decision: z.enum(['APROBADA', 'RECHAZADA']),
  comentario: z.string().trim().max(500).optional(),
});
export type Revision = z.infer<typeof RevisionSchema>;
