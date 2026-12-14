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

/** Texto que hay que escribir para borrar TODAS las justificaciones (evita borrar por un clic accidental). */
export const CONFIRMACION_BORRAR_TODO = 'BORRAR TODO';

export const BorrarTodoSchema = z.object({
  confirmacion: z.literal(CONFIRMACION_BORRAR_TODO, {
    error: `Escribe exactamente "${CONFIRMACION_BORRAR_TODO}" para confirmar`,
  }),
});
export type BorrarTodo = z.infer<typeof BorrarTodoSchema>;
