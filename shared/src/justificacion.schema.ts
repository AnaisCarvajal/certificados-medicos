import { z } from 'zod';
import { NRC_REGEX } from './asignatura.schema';
import { CODIGOS_CARRERA } from './catalogos/carreras';
import { MOTIVOS, TIPOS_ACTIVIDAD } from './catalogos/tipos-actividad';
import { esFechaIsoValida } from './fechas';
import { esRutValido, normalizarRut } from './rut';

/** Mensajes de error. Los muestra el frontend y los devuelve el backend: son los mismos. */
export const MENSAJES = {
  requerido: 'Esta pregunta es obligatoria',
  largo: 'La respuesta es demasiado larga',
  rut: 'Ingresa un RUT válido, por ejemplo 12.345.678-5',
  carrera: 'Selecciona una carrera de la lista',
  nrc: 'Escoge una asignatura de la lista',
  tipoActividad: 'Selecciona un tipo de actividad',
  fecha: 'Ingresa una fecha válida',
  rangoFechas: 'La fecha hasta no puede ser anterior a la fecha desde',
  nombreCorto: 'Escribe al menos un nombre y un apellido',
} as const;

const colapsarEspacios = (valor: string) => valor.replace(/\s+/g, ' ');

const textoObligatorio = (max: number) =>
  z
    .string({ error: MENSAJES.requerido })
    .trim()
    .min(1, MENSAJES.requerido)
    .max(max, MENSAJES.largo)
    .transform(colapsarEspacios);

/** Nombre + apellido: al menos dos palabras. Se usa para comparar contra el certificado. */
const nombrePersona = textoObligatorio(120).refine(
  (valor) => valor.split(' ').filter((parte) => parte.length > 1).length >= 2,
  MENSAJES.nombreCorto,
);

const fechaIso = z
  .string({ error: MENSAJES.requerido })
  .trim()
  .min(1, MENSAJES.requerido)
  .refine(esFechaIsoValida, MENSAJES.fecha);

/**
 * Schema del formulario de justificación (todo menos el archivo, que viaja aparte en el multipart).
 *
 *  - Frontend: valida cada campo con `JustificacionSchema.shape.<campo>` y el rango de fechas con el schema completo.
 *  - Backend:  `JustificacionSchema.parse(body)` y guarda la salida ya normalizada (RUT "12345678-5", espacios, etc.).
 */
export const JustificacionSchema = z
  .object({
    nombreCompleto: nombrePersona,
    rut: z
      .string({ error: MENSAJES.requerido })
      .trim()
      .min(1, MENSAJES.requerido)
      .refine(esRutValido, MENSAJES.rut)
      .transform(normalizarRut),
    carrera: z.enum(CODIGOS_CARRERA, { error: MENSAJES.carrera }),
    nrc: z.string({ error: MENSAJES.nrc }).trim().regex(NRC_REGEX, MENSAJES.nrc),
    nombreProfesional: nombrePersona,
    fechaDesde: fechaIso,
    fechaHasta: z
      .union([z.literal(''), fechaIso], { error: MENSAJES.fecha })
      .optional()
      .transform((valor) => valor || undefined),
    tipoActividad: z.enum(TIPOS_ACTIVIDAD, { error: MENSAJES.tipoActividad }),
    motivo: z.enum(MOTIVOS).default('CERTIFICADO_MEDICO'),
  })
  .refine((datos) => rangoFechasValido(datos.fechaDesde, datos.fechaHasta), {
    path: ['fechaHasta'],
    message: MENSAJES.rangoFechas,
  });

/**
 * Regla entre campos (fecha hasta ≥ fecha desde). Se exporta aparte para que el frontend
 * la evalúe aunque otros campos todavía tengan errores (Zod no corre `.refine` del objeto en ese caso).
 */
export function rangoFechasValido(desde: string | undefined, hasta: string | undefined): boolean {
  return !desde || !hasta || hasta >= desde;
}

/** Lo que envía el formulario (todo string, como sale de los inputs). */
export type JustificacionEntrada = z.input<typeof JustificacionSchema>;
/** Lo que obtiene el backend tras validar y normalizar. */
export type JustificacionDatos = z.output<typeof JustificacionSchema>;
export type CampoJustificacion = keyof typeof JustificacionSchema.shape;

/** Campos que el formulario rellena (motivo es fijo por ahora). */
export const CAMPOS_FORMULARIO = [
  'nombreCompleto',
  'rut',
  'carrera',
  'nrc',
  'nombreProfesional',
  'fechaDesde',
  'fechaHasta',
  'tipoActividad',
] as const satisfies readonly CampoJustificacion[];

/** Convierte los errores de Zod en `{ campo: mensaje }` (primer error de cada campo). */
export function erroresPorCampo(error: z.ZodError): Record<string, string> {
  const errores: Record<string, string> = {};
  for (const issue of error.issues) {
    const campo = String(issue.path[0] ?? '_');
    errores[campo] ??= issue.message;
  }
  return errores;
}
