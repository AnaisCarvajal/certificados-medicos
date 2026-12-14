import { z } from 'zod';
import { EstadoSchema, type RegistroJustificacion } from './resultado.schema';

/**
 * Lo que ve el panel de administración: SOLO lo necesario para gestionar las justificaciones.
 *
 * Queda fuera a propósito (minimización de datos, Ley 21.719):
 *  - el nombre del profesional (puede revelar la especialidad y, con ella, algo de salud),
 *  - el correo del estudiante y los correos de coordinación,
 *  - la lectura del certificado (fechas encontradas, criterios, método de lectura) y su hash.
 * El PDF no viaja en el resumen: se pide aparte (`GET /api/admin/justificaciones/:id/documento`) y solo
 * existe mientras está EN_REVISION. El diagnóstico nunca se guarda, así que no puede aparecer en ningún lado.
 */
export const ResumenJustificacionSchema = z.object({
  id: z.string(),
  creadaEn: z.string(),
  estado: EstadoSchema,
  alumno: z.object({ nombreCompleto: z.string(), rut: z.string() }),
  /** Código de la carrera; el nombre lo pone el panel con `GET /api/carreras`. */
  carrera: z.string(),
  asignaturas: z.array(
    z.object({
      codigo: z.string(),
      nombre: z.string(),
      /** ¿Ya se avisó a la coordinación de esta asignatura? */
      avisada: z.boolean(),
      avisadaEn: z.string().optional(),
    }),
  ),
  fechaDesde: z.string(),
  fechaHasta: z.string().optional(),
  /** Lo que se le dijo al estudiante (motivos de rechazo), sin el nombre del profesional. */
  observaciones: z.array(z.string()),
  /** Alertas de la verificación automática para quien revisa (p. ej. "RUT distinto"), sin el nombre del profesional. */
  notasInternas: z.array(z.string()),
  /** ¿Se puede ver el PDF? Solo mientras está EN_REVISION. */
  documentoDisponible: z.boolean(),
  revision: z
    .object({
      revisadaEn: z.string(),
      decision: z.enum(['APROBADA', 'RECHAZADA']),
      comentario: z.string().optional(),
    })
    .optional(),
});
export type ResumenJustificacion = z.infer<typeof ResumenJustificacionSchema>;

export const ListaResumenSchema = z.array(ResumenJustificacionSchema);

/**
 * Arma el resumen copiando campo por campo (lista blanca): un campo nuevo del registro
 * NO aparece en el panel a menos que se agregue aquí a propósito.
 */
export function resumirJustificacion(registro: RegistroJustificacion): ResumenJustificacion {
  // Los motivos de rechazo pueden citar al profesional ("...que ingresaste (Juan Soto)"): se oculta.
  const ocultarProfesional = (texto: string) =>
    texto.replaceAll(registro.nombreProfesional, 'nombre oculto');
  return {
    id: registro.id,
    creadaEn: registro.creadaEn,
    estado: registro.estado,
    alumno: { nombreCompleto: registro.alumno.nombreCompleto, rut: registro.alumno.rut },
    carrera: registro.carrera,
    asignaturas: registro.asignaturas.map((asignatura) => ({
      codigo: asignatura.codigo,
      nombre: asignatura.nombre,
      avisada: asignatura.notificacion.enviada,
      avisadaEn: asignatura.notificacion.enviadaEn,
    })),
    fechaDesde: registro.fechaDesde,
    fechaHasta: registro.fechaHasta,
    observaciones: registro.observaciones.map(ocultarProfesional),
    notasInternas: registro.notasInternas.map(ocultarProfesional),
    documentoDisponible: !!registro.documento.archivo,
    revision: registro.revision && {
      revisadaEn: registro.revision.revisadaEn,
      decision: registro.revision.decision,
      comentario: registro.revision.comentario,
    },
  };
}

/** Body de `POST /api/admin/sesion` (inicio de sesión del panel). */
export const InicioSesionSchema = z.object({
  usuario: z.string({ error: 'Escribe tu usuario' }).trim().min(1, 'Escribe tu usuario').max(100),
  clave: z.string({ error: 'Escribe tu contraseña' }).min(1, 'Escribe tu contraseña').max(200),
});
export type InicioSesion = z.infer<typeof InicioSesionSchema>;

export const LARGO_MINIMO_CLAVE = 8;

/** Body de `PUT /api/admin/sesion/clave` (cambiar la contraseña del panel). */
export const CambioClaveSchema = z
  .object({
    claveActual: z.string({ error: 'Escribe la contraseña actual' }).min(1, 'Escribe la contraseña actual'),
    claveNueva: z
      .string({ error: 'Escribe la nueva contraseña' })
      .min(LARGO_MINIMO_CLAVE, `Usa al menos ${LARGO_MINIMO_CLAVE} caracteres`)
      .max(200),
  })
  .refine((d) => d.claveNueva !== d.claveActual, {
    path: ['claveNueva'],
    error: 'La nueva contraseña debe ser distinta de la actual',
  });
export type CambioClave = z.infer<typeof CambioClaveSchema>;

/** Respuesta del inicio de sesión: el token va en `x-admin-token` en cada petición del panel. */
export const SesionAdminSchema = z.object({
  token: z.string(),
  usuario: z.string(),
  /** Vencimiento (ms desde 1970). */
  expira: z.number(),
});
export type SesionAdmin = z.infer<typeof SesionAdminSchema>;

/** Texto que hay que escribir para borrar TODAS las justificaciones (evita borrar por un clic accidental). */
export const CONFIRMACION_BORRAR_TODO = 'BORRAR TODO';

export const BorrarTodoSchema = z.object({
  confirmacion: z.literal(CONFIRMACION_BORRAR_TODO, {
    error: `Escribe exactamente "${CONFIRMACION_BORRAR_TODO}" para confirmar`,
  }),
});
export type BorrarTodo = z.infer<typeof BorrarTodoSchema>;
