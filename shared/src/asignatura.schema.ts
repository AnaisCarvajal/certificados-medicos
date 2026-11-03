import { z } from 'zod';

/**
 * Catálogo académico: carreras, coordinadores/as y asignaturas. Vive en la BD (tablas `carreras`,
 * `coordinadores` y `asignaturas`); la primera vez se llena con backend/data/carreras.json y asignaturas.json.
 */

// ── Carreras ─────────────────────────────────────────────────────────────────────────────

/**
 * `codigo` (ENF) es lo que se guarda en cada justificación y asignatura: no se cambia una vez creada.
 * `nombre` (Enfermería) es lo que se muestra y sí se puede cambiar.
 */
export const CarreraSchema = z.object({
  codigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,10}$/, 'El código debe tener de 2 a 10 letras'),
  nombre: z.string().trim().min(1, 'Escribe el nombre de la carrera').max(120),
});
export type Carrera = z.infer<typeof CarreraSchema>;

export const ListaCarrerasSchema = z.array(CarreraSchema);

/** Código de carrera en un formulario o registro. Que exista en la BD lo comprueba el backend. */
export const CodigoCarreraSchema = z
  .string({ error: 'Elige una carrera' })
  .trim()
  .min(1, 'Elige una carrera');

// ── Coordinadores/as ─────────────────────────────────────────────────────────────────────

export const CorreoSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Escribe un correo válido'));

/** Una persona que coordina una o más asignaturas. Su correo se escribe una sola vez. */
export const CoordinadorSchema = z.object({
  id: z.string().min(1),
  nombre: z.string().trim().min(1, 'Escribe el nombre del coordinador/a').max(120),
  correo: CorreoSchema,
});
export type Coordinador = z.infer<typeof CoordinadorSchema>;

/** Body de `POST /api/admin/coordinadores` y `PUT /api/admin/coordinadores/:id`. */
export const CoordinadorEntradaSchema = CoordinadorSchema.omit({ id: true });
export type CoordinadorEntrada = z.infer<typeof CoordinadorEntradaSchema>;

/** Lo que ve el panel: cada coordinador/a con cuántas asignaturas tiene a cargo. */
export const CoordinadorAdminSchema = CoordinadorSchema.extend({ asignaturas: z.number() });
export type CoordinadorAdmin = z.infer<typeof CoordinadorAdminSchema>;
export const ListaCoordinadoresAdminSchema = z.array(CoordinadorAdminSchema);

// ── Asignaturas ──────────────────────────────────────────────────────────────────────────

export const NRC_REGEX = /^\d{5}$/;
const NrcSchema = z.string().trim().regex(NRC_REGEX, 'El NRC debe tener 5 dígitos');
const NombreAsignaturaSchema = z
  .string()
  .trim()
  .min(1, 'Escribe el nombre de la asignatura')
  .max(150);

/** Lo que entrega `GET /api/asignaturas` al formulario (sin datos de contacto). */
export const AsignaturaSchema = z.object({
  nrc: NrcSchema,
  nombre: NombreAsignaturaSchema,
  /** Nombre del coordinador/a (se muestra en el desplegable). */
  coordinador: z.string().trim().min(1).max(120),
  /** El formulario muestra solo las de la carrera elegida. */
  carrera: CodigoCarreraSchema,
});
export type Asignatura = z.infer<typeof AsignaturaSchema>;

export const ListaAsignaturasSchema = z.array(AsignaturaSchema);

/**
 * Una asignatura con su coordinador/a "resuelto" (nombre y correo): lo que usa el backend para validar
 * un envío y avisar a coordinación, y lo que debe entregar una API institucional externa.
 * El correo nunca se envía al formulario público.
 */
export const AsignaturaCatalogoSchema = AsignaturaSchema.extend({
  coordinadorEmail: CorreoSchema,
});
export type AsignaturaCatalogo = z.infer<typeof AsignaturaCatalogoSchema>;

export const CatalogoAsignaturasSchema = z.array(AsignaturaCatalogoSchema);

/** Lo que ve el panel: la asignatura resuelta + el id de su coordinador/a (para editarla). */
export const AsignaturaAdminSchema = AsignaturaCatalogoSchema.extend({
  coordinadorId: z.string(),
});
export type AsignaturaAdmin = z.infer<typeof AsignaturaAdminSchema>;
export const ListaAsignaturasAdminSchema = z.array(AsignaturaAdminSchema);

/** Body de `POST /api/admin/asignaturas`: la asignatura apunta a un coordinador/a existente. */
export const AsignaturaEntradaSchema = z.object({
  nrc: NrcSchema,
  nombre: NombreAsignaturaSchema,
  carrera: CodigoCarreraSchema,
  coordinadorId: z.string({ error: 'Elige un coordinador/a' }).trim().min(1, 'Elige un coordinador/a'),
});
export type AsignaturaEntrada = z.infer<typeof AsignaturaEntradaSchema>;

/** Body de `PUT /api/admin/asignaturas/:nrc`: el NRC identifica la asignatura y no se cambia. */
export const AsignaturaEdicionSchema = AsignaturaEntradaSchema.omit({ nrc: true });
export type AsignaturaEdicion = z.infer<typeof AsignaturaEdicionSchema>;

/** Texto del desplegable: "NOMBRE DE LA ASIGNATURA - 12345 - NOMBRE COORDINADOR" (en mayúsculas). */
export function etiquetaAsignatura(
  asignatura: Pick<Asignatura, 'nrc' | 'nombre' | 'coordinador'>,
): string {
  return `${asignatura.nombre} - ${asignatura.nrc} - ${asignatura.coordinador}`.toLocaleUpperCase(
    'es-CL',
  );
}
