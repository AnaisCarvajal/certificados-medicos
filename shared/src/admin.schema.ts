import { z } from 'zod';
import { CODIGOS_CARRERA } from './catalogos/carreras';
import { EstadoSchema, type RegistroJustificacion } from './resultado.schema';

/**
 * Lo que ve el panel de administración: SOLO lo necesario para gestionar las justificaciones.
 *
 * Queda fuera a propósito (minimización de datos, Ley 21.719):
 *  - el nombre del profesional (puede revelar la especialidad y, con ella, algo de salud),
 *  - el correo del estudiante y los correos de coordinación,
 *  - la lectura del certificado (fechas encontradas, criterios, método de lectura) y su hash,
 *  - el PDF (además, solo existe mientras está EN_REVISION),
 *  - las notas internas de la revisión automática.
 * El diagnóstico nunca se guarda, así que no puede aparecer en ningún lado.
 */
export const ResumenJustificacionSchema = z.object({
  id: z.string(),
  creadaEn: z.string(),
  estado: EstadoSchema,
  alumno: z.object({ nombreCompleto: z.string(), rut: z.string() }),
  carrera: z.enum(CODIGOS_CARRERA),
  asignaturas: z.array(
    z.object({
      nrc: z.string(),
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
});
export type ResumenJustificacion = z.infer<typeof ResumenJustificacionSchema>;

export const ListaResumenSchema = z.array(ResumenJustificacionSchema);

/**
 * Arma el resumen copiando campo por campo (lista blanca): un campo nuevo del registro
 * NO aparece en el panel a menos que se agregue aquí a propósito.
 */
export function resumirJustificacion(registro: RegistroJustificacion): ResumenJustificacion {
  return {
    id: registro.id,
    creadaEn: registro.creadaEn,
    estado: registro.estado,
    alumno: { nombreCompleto: registro.alumno.nombreCompleto, rut: registro.alumno.rut },
    carrera: registro.carrera,
    asignaturas: registro.asignaturas.map((asignatura) => ({
      nrc: asignatura.nrc,
      nombre: asignatura.nombre,
      avisada: asignatura.notificacion.enviada,
      avisadaEn: asignatura.notificacion.enviadaEn,
    })),
    fechaDesde: registro.fechaDesde,
    fechaHasta: registro.fechaHasta,
    // Los motivos de rechazo pueden citar al profesional ("...que ingresaste (Juan Soto)"): se oculta.
    observaciones: registro.observaciones.map((texto) =>
      texto.replaceAll(registro.nombreProfesional, 'nombre oculto'),
    ),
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
