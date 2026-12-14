import { z } from 'zod';
import { conCodigo } from './asignatura.schema';
import { MOTIVOS } from './catalogos/motivos';

export const ESTADOS = ['APROBADA', 'EN_REVISION', 'RECHAZADA'] as const;
export const EstadoSchema = z.enum(ESTADOS, {
  error: 'Estado inválido: usa APROBADA, EN_REVISION o RECHAZADA',
});
export type Estado = z.infer<typeof EstadoSchema>;

/**
 * Respuesta de `POST /api/justificaciones` al estudiante: EN_REVISION (se guardó y una persona la revisará)
 * o RECHAZADA (no pasó la verificación automática; NO se guarda, por eso no trae folio).
 */
export const ResultadoJustificacionSchema = z.object({
  id: z.string().optional(),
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

/** Estado del aviso a coordinación. Va POR ASIGNATURA: si falla el correo de una, las otras no se ven afectadas. */
export const NotificacionSchema = z.object({
  enviada: z.boolean(),
  enviadaEn: z.string().optional(),
});
export type Notificacion = z.infer<typeof NotificacionSchema>;

/**
 * Una asignatura dentro de una justificación: copia de los datos del catálogo al enviarla + su propio aviso.
 * Sin `carrera` (la justificación ya la trae y los registros antiguos no la tienen).
 * Las justificaciones guardadas antes del cambio a código de asignatura traen `nrc`: se leen igual (`conCodigo`).
 */
export const AsignaturaJustificadaSchema = z.preprocess(
  conCodigo,
  z.object({
    codigo: z.string(),
    nombre: z.string(),
    /** Coordinador/a al momento de enviarla (si tenía). Los avisos usan el vigente del catálogo. */
    coordinador: z.string().nullish(),
    coordinadorEmail: z.string().nullish(),
    notificacion: NotificacionSchema,
  }),
);
export type AsignaturaJustificada = z.infer<typeof AsignaturaJustificadaSchema>;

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
  alumno: z.object({ nombreCompleto: z.string(), rut: z.string(), correo: z.string() }),
  /** Código de la carrera (tabla `carreras`). */
  carrera: z.string(),
  /** Una justificación (un folio, un certificado, una revisión) puede cubrir varias asignaturas. */
  asignaturas: z.array(AsignaturaJustificadaSchema).min(1),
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
  /** Qué textos aceptó el estudiante y cuándo (ver `TEXTOS_ACEPTACION`). */
  aceptaciones: z.object({
    version: z.string(),
    declaracionVeraz: z.literal(true),
    consentimientoDatos: z.literal(true),
    aceptadasEn: z.string(),
  }),
  revision: z
    .object({
      revisadaEn: z.string(),
      decision: z.enum(['APROBADA', 'RECHAZADA']),
      comentario: z.string().optional(),
    })
    .optional(),
});
export type RegistroJustificacion = z.infer<typeof RegistroJustificacionSchema>;

export const MAX_MOTIVO_RECHAZO = 500;

/** Body de `PATCH /api/admin/justificaciones/:id/revision`. Al rechazar, el motivo es obligatorio. */
export const RevisionSchema = z
  .object({
    decision: z.enum(['APROBADA', 'RECHAZADA']),
    comentario: z
      .string()
      .trim()
      .max(MAX_MOTIVO_RECHAZO, `Máximo ${MAX_MOTIVO_RECHAZO} caracteres`)
      .optional(),
  })
  .refine((revision) => revision.decision === 'APROBADA' || !!revision.comentario, {
    path: ['comentario'],
    error: 'Escribe el motivo del rechazo',
  });
export type Revision = z.infer<typeof RevisionSchema>;
