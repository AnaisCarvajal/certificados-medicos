import { z } from 'zod';
import { CODIGO_ASIGNATURA_REGEX } from './asignatura.schema';
import { MOTIVOS } from './catalogos/motivos';
import { esFechaIsoValida } from './fechas';
import { esRutValido, normalizarRut } from './rut';

/** Máximo de asignaturas que se pueden justificar en un mismo envío. */
export const MAX_ASIGNATURAS = 10;

/** Solo se acepta el correo institucional de estudiantes. */
export const DOMINIO_CORREO = '@alumnos.ucn.cl';

/** Mensajes de error. Los muestra el frontend y los devuelve el backend: son los mismos. */
export const MENSAJES = {
  requerido: 'Esta pregunta es obligatoria',
  largo: 'La respuesta es demasiado larga',
  rut: 'Ingresa un RUT válido, por ejemplo 12.345.678-5',
  carrera: 'Selecciona una carrera de la lista',
  codigo: 'Escoge una asignatura de la lista',
  asignaturas: 'Agrega al menos una asignatura',
  asignaturasMaximo: `Puedes justificar hasta ${MAX_ASIGNATURAS} asignaturas por envío`,
  asignaturaRepetida: 'Agregaste la misma asignatura más de una vez',
  correo: `Ingresa tu correo institucional, por ejemplo nombre.apellido${DOMINIO_CORREO}`,
  declaracion: 'Debes confirmar la declaración para enviar tu justificación',
  consentimiento: 'Debes autorizar el uso de tus datos para enviar tu justificación',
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

/** "Nombre.Apellido@Alumnos.UCN.cl " → válido (se compara sin espacios y en minúsculas). */
export function esCorreoInstitucional(valor: string): boolean {
  const correo = valor.trim().toLowerCase();
  return (
    correo.endsWith(DOMINIO_CORREO) &&
    /^[a-z0-9._%+-]+$/.test(correo.slice(0, -DOMINIO_CORREO.length))
  );
}

/**
 * Textos que el estudiante acepta al enviar. Se guarda la VERSIÓN aceptada junto con la fecha,
 * para poder demostrar qué se aceptó y cuándo (principio de responsabilidad, Ley 21.719).
 * Si cambias un texto, sube la versión.
 */
export const TEXTOS_ACEPTACION = {
  version: '2026-10',
  declaracionVeraz:
    'Declaro que la información entregada es verdadera y que las asignaturas marcadas tienen actividades durante los días de mi licencia.',
  consentimientoDatos:
    'Autorizo el uso de mis datos personales y de salud solo para justificar mi inasistencia y avisar a la coordinación de cada asignatura. No se guarda el diagnóstico.',
} as const;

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
    // Que la carrera exista lo comprueba el backend contra la BD (tabla `carreras`).
    carrera: z.string({ error: MENSAJES.carrera }).trim().min(1, MENSAJES.carrera),
    correo: z
      .string({ error: MENSAJES.requerido })
      .trim()
      .min(1, MENSAJES.requerido)
      .max(120, MENSAJES.largo)
      .refine(esCorreoInstitucional, MENSAJES.correo)
      .transform((valor) => valor.toLowerCase()),
    /** Una o más asignaturas (código de asignatura). La licencia cubre días completos en todas ellas. */
    codigos: z
      .array(z.string({ error: MENSAJES.codigo }).trim().regex(CODIGO_ASIGNATURA_REGEX, MENSAJES.codigo), {
        error: MENSAJES.asignaturas,
      })
      .min(1, MENSAJES.asignaturas)
      .max(MAX_ASIGNATURAS, MENSAJES.asignaturasMaximo)
      .refine((codigos) => new Set(codigos).size === codigos.length, MENSAJES.asignaturaRepetida),
    nombreProfesional: nombrePersona,
    fechaDesde: fechaIso,
    fechaHasta: z
      .union([z.literal(''), fechaIso], { error: MENSAJES.fecha })
      .optional()
      .transform((valor) => valor || undefined),
    declaracionVeraz: z.literal(true, { error: MENSAJES.declaracion }),
    consentimientoDatos: z.literal(true, { error: MENSAJES.consentimiento }),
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

/** Lo que envía el formulario (como sale de los inputs: textos, la lista de códigos de asignatura y las casillas). */
export type JustificacionEntrada = z.input<typeof JustificacionSchema>;
/** Lo que obtiene el backend tras validar y normalizar. */
export type JustificacionDatos = z.output<typeof JustificacionSchema>;
export type CampoJustificacion = keyof typeof JustificacionSchema.shape;

/** Campos que el formulario rellena (motivo es fijo por ahora). */
export const CAMPOS_FORMULARIO = [
  'nombreCompleto',
  'rut',
  'correo',
  'carrera',
  'codigos',
  'nombreProfesional',
  'fechaDesde',
  'fechaHasta',
  'declaracionVeraz',
  'consentimientoDatos',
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
