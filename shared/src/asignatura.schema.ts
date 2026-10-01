import { z } from 'zod';

export const NRC_REGEX = /^\d{5}$/;

/** Lo que entrega `GET /api/asignaturas` al formulario (sin datos de contacto). */
export const AsignaturaSchema = z.object({
  nrc: z.string().regex(NRC_REGEX, 'El NRC debe tener 5 dígitos'),
  nombre: z.string().trim().min(1),
  coordinador: z.string().trim().min(1),
});
export type Asignatura = z.infer<typeof AsignaturaSchema>;

export const ListaAsignaturasSchema = z.array(AsignaturaSchema);

/**
 * Lo que debe entregar la fuente de asignaturas al backend (archivo JSON local o API externa).
 * Incluye el correo del coordinador para las notificaciones; nunca se envía al navegador.
 */
export const AsignaturaCatalogoSchema = AsignaturaSchema.extend({
  coordinadorEmail: z.email(),
});
export type AsignaturaCatalogo = z.infer<typeof AsignaturaCatalogoSchema>;

export const CatalogoAsignaturasSchema = z.array(AsignaturaCatalogoSchema);

/** Texto del desplegable: "NOMBRE DE LA ASIGNATURA - 12345 - NOMBRE COORDINADOR" (en mayúsculas). */
export function etiquetaAsignatura(asignatura: Asignatura): string {
  return `${asignatura.nombre} - ${asignatura.nrc} - ${asignatura.coordinador}`.toLocaleUpperCase(
    'es-CL',
  );
}
