import { z } from 'zod';

/**
 * Catálogo académico: carreras, coordinadores/as y asignaturas. Vive en la BD (tablas `carreras`,
 * `coordinadores`, `asignaturas` y `asignatura_carreras`). Las asignaturas se traen de Banner (malla de cada
 * carrera) y los coordinadores se asignan en /admin; la primera vez se llena con backend/data/*.json.
 */

// ── Carreras ─────────────────────────────────────────────────────────────────────────────

/**
 * `codigo` (ENF) es lo que se guarda en cada justificación y asignatura: no se cambia una vez creada.
 * `nombre` (Enfermería) es lo que se muestra y sí se puede cambiar.
 * `codigoBanner` (8516) es el código de la carrera en Banner/Argos: con él se trae su malla.
 */
export const CarreraSchema = z.object({
  codigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,10}$/, 'El código debe tener de 2 a 10 letras'),
  nombre: z.string().trim().min(1, 'Escribe el nombre de la carrera').max(120),
  codigoBanner: z
    .string()
    .trim()
    .regex(/^\d{3,8}$/, 'El código de Banner es numérico')
    .optional(),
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

/**
 * Código de la asignatura en Banner (MATERIA-CURSO, p. ej. DCCL-07003). Identifica la asignatura, no la sección:
 * una asignatura tiene varios NRC (paralelos, cátedra, ayudantía…) pero un solo código y un solo coordinador/a.
 * Se aceptan letras, números y guion para no depender del formato exacto de cada fuente.
 */
export const CODIGO_ASIGNATURA_REGEX = /^[A-Z0-9][A-Z0-9-]{2,19}$/;
const CodigoAsignaturaSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(CODIGO_ASIGNATURA_REGEX, 'Usa solo letras, números y guion (por ejemplo DCCL-07003)');
const NombreAsignaturaSchema = z
  .string()
  .trim()
  .min(1, 'Escribe el nombre de la asignatura')
  .max(150);

/**
 * En qué carrera se dicta una asignatura y en qué semestre de su malla (null si no se sabe, p. ej. agregada a mano).
 * Una misma asignatura puede estar en varias carreras (p. ej. Salud Pública en Enfermería, Kinesiología y Nutrición).
 */
export const AsignaturaEnCarreraSchema = z.object({
  carrera: CodigoCarreraSchema,
  semestre: z.number().int().min(1).max(20).nullable(),
});
export type AsignaturaEnCarrera = z.infer<typeof AsignaturaEnCarreraSchema>;

/** Lo que entrega `GET /api/asignaturas` al formulario (sin datos de contacto). */
export const AsignaturaSchema = z.object({
  codigo: CodigoAsignaturaSchema,
  nombre: NombreAsignaturaSchema,
  /** Nombre del coordinador/a; null mientras no se asigne en /admin. */
  coordinador: z.string().nullable(),
  /** El formulario muestra solo las de la carrera elegida, agrupadas por semestre. */
  carreras: z.array(AsignaturaEnCarreraSchema).min(1),
});
export type Asignatura = z.infer<typeof AsignaturaSchema>;

export const ListaAsignaturasSchema = z.array(AsignaturaSchema);

/**
 * Una asignatura con su coordinador/a "resuelto" (nombre y correo): lo que usa el backend para validar
 * un envío y avisar a coordinación. El correo nunca se envía al formulario público.
 */
export const AsignaturaCatalogoSchema = AsignaturaSchema.extend({
  coordinadorEmail: z.string().nullable(),
});
export type AsignaturaCatalogo = z.infer<typeof AsignaturaCatalogoSchema>;

/** Lo que ve el panel: la asignatura resuelta + el id de su coordinador/a (para editarla). */
export const AsignaturaAdminSchema = AsignaturaCatalogoSchema.extend({
  coordinadorId: z.string().nullable(),
});
export type AsignaturaAdmin = z.infer<typeof AsignaturaAdminSchema>;
export const ListaAsignaturasAdminSchema = z.array(AsignaturaAdminSchema);

/** Body de `POST /api/admin/asignaturas`. El coordinador/a es opcional (null = sin asignar). */
export const AsignaturaEntradaSchema = z.object({
  codigo: CodigoAsignaturaSchema,
  nombre: NombreAsignaturaSchema,
  /** Códigos de las carreras donde se dicta (el semestre se conserva si ya venía de Banner). */
  carreras: z.array(CodigoCarreraSchema).min(1, 'Elige al menos una carrera'),
  coordinadorId: z.string().trim().min(1).nullable(),
});
export type AsignaturaEntrada = z.infer<typeof AsignaturaEntradaSchema>;

/** Body de `PUT /api/admin/asignaturas/:codigo`: el código identifica la asignatura y no se cambia. */
export const AsignaturaEdicionSchema = AsignaturaEntradaSchema.omit({ codigo: true });
export type AsignaturaEdicion = z.infer<typeof AsignaturaEdicionSchema>;

/**
 * Formato "plano" de la lista inicial (backend/data/asignaturas.json) y de versiones anteriores de la BD:
 * una carrera y el coordinador/a escrito dentro de cada asignatura.
 */
export const AsignaturaPlanaSchema = z.object({
  codigo: CodigoAsignaturaSchema,
  nombre: NombreAsignaturaSchema,
  carrera: CodigoCarreraSchema,
  coordinador: z.string().trim().min(1).max(120),
  coordinadorEmail: CorreoSchema,
});
export type AsignaturaPlana = z.infer<typeof AsignaturaPlanaSchema>;
export const ListaAsignaturasPlanasSchema = z.array(AsignaturaPlanaSchema);

/** Resultado de `POST /api/admin/banner/sincronizar`. */
export const ResumenSincronizacionSchema = z.object({
  carreras: z.array(
    z.object({
      codigo: z.string(),
      nombre: z.string(),
      codigoBanner: z.string(),
      /** Versiones de malla consultadas (las más recientes). */
      catalogos: z.array(z.string()),
      asignaturas: z.number(),
      error: z.string().optional(),
    }),
  ),
  nuevas: z.number(),
  actualizadas: z.number(),
  /** Asignaturas que ya no están en la malla de Banner de ninguna de sus carreras. */
  eliminadas: z.number(),
  /** Asignaturas (de todo el catálogo) que todavía no tienen coordinador/a. */
  sinCoordinador: z.number(),
});
export type ResumenSincronizacion = z.infer<typeof ResumenSincronizacionSchema>;

/**
 * Datos guardados antes del cambio a código de asignatura traen `nrc` en vez de `codigo`.
 * Se usa al leerlos (justificaciones antiguas, BD o archivos del formato anterior) para no perderlos.
 */
export function conCodigo(valor: unknown): unknown {
  if (valor && typeof valor === 'object' && 'nrc' in valor && !('codigo' in valor)) {
    const { nrc, ...resto } = valor as { nrc: unknown };
    return { ...resto, codigo: nrc };
  }
  return valor;
}

/** Texto del desplegable: "NOMBRE DE LA ASIGNATURA - CÓDIGO - COORDINADOR" (en mayúsculas). */
export function etiquetaAsignatura(asignatura: {
  codigo: string;
  nombre: string;
  coordinador?: string | null;
}): string {
  return [asignatura.nombre, asignatura.codigo, asignatura.coordinador]
    .filter(Boolean)
    .join(' - ')
    .toLocaleUpperCase('es-CL');
}

/** "3.er semestre", "1.er semestre"… (null → "Sin semestre"). */
export function etiquetaSemestre(semestre: number | null): string {
  if (semestre === null) {
    return 'Sin semestre';
  }
  const sufijo = semestre === 1 || semestre === 3 ? '.er' : '.º';
  return `${semestre}${sufijo} semestre`;
}
