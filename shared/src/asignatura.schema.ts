import { z } from 'zod';
import { CODIGOS_CARRERA } from './catalogos/carreras';

export const NRC_REGEX = /^\d{5}$/;

/** Lo que entrega `GET /api/asignaturas` al formulario (sin datos de contacto). */
export const AsignaturaSchema = z.object({
  nrc: z.string().trim().regex(NRC_REGEX, 'El NRC debe tener 5 dígitos'),
  nombre: z.string().trim().min(1, 'Escribe el nombre de la asignatura').max(150),
  coordinador: z.string().trim().min(1, 'Escribe el nombre del coordinador/a').max(120),
  /** Código de la carrera (ver `catalogos/carreras.ts`): el formulario muestra solo las de la carrera elegida. */
  carrera: z.enum(CODIGOS_CARRERA, { error: 'Elige una carrera' }),
});
export type Asignatura = z.infer<typeof AsignaturaSchema>;

export const ListaAsignaturasSchema = z.array(AsignaturaSchema);

/**
 * Lo que debe entregar la fuente de asignaturas al backend (BD, archivo JSON o API externa).
 * Incluye el correo del coordinador para las notificaciones; nunca se envía al formulario público.
 * También es el body con que el panel crea o edita una asignatura.
 */
export const AsignaturaCatalogoSchema = AsignaturaSchema.extend({
  coordinadorEmail: z.string().trim().toLowerCase().pipe(z.email('Escribe un correo válido')),
});
export type AsignaturaCatalogo = z.infer<typeof AsignaturaCatalogoSchema>;

export const CatalogoAsignaturasSchema = z.array(AsignaturaCatalogoSchema);

/** Body de `PUT /api/admin/asignaturas/:nrc`: el NRC identifica la asignatura y no se cambia. */
export const AsignaturaEdicionSchema = AsignaturaCatalogoSchema.omit({ nrc: true });
export type AsignaturaEdicion = z.infer<typeof AsignaturaEdicionSchema>;

/** Texto del desplegable: "NOMBRE DE LA ASIGNATURA - 12345 - NOMBRE COORDINADOR" (en mayúsculas). */
export function etiquetaAsignatura(asignatura: Pick<Asignatura, 'nrc' | 'nombre' | 'coordinador'>): string {
  return `${asignatura.nombre} - ${asignatura.nrc} - ${asignatura.coordinador}`.toLocaleUpperCase(
    'es-CL',
  );
}
