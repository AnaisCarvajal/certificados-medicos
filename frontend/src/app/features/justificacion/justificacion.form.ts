import { NonNullableFormBuilder } from '@angular/forms';
import {
  CAMPOS_FORMULARIO,
  JustificacionSchema,
  MENSAJES,
  rangoFechasValido,
  validarDocumento,
} from '@shared';
import { validadorSchema } from '../../core/schema-validators';

type CampoFormulario = (typeof CAMPOS_FORMULARIO)[number];

/** Cada campo se valida con el MISMO schema que usa el backend (`shared/src/justificacion.schema.ts`). */
const campo = (nombre: CampoFormulario) => validadorSchema(JustificacionSchema.shape[nombre]);

export function createJustificacionForm(fb: NonNullableFormBuilder) {
  return fb.group(
    {
      nombreCompleto: ['', campo('nombreCompleto')],
      rut: ['', campo('rut')],
      carrera: ['', campo('carrera')],
      nrc: ['', campo('nrc')],
      nombreProfesional: ['', campo('nombreProfesional')],
      fechaDesde: ['', campo('fechaDesde')],
      fechaHasta: ['', campo('fechaHasta')],
      tipoActividad: ['', campo('tipoActividad')],
      documento: fb.control<File | null>(null, (control) => {
        const mensaje = validarDocumento(control.value as File | null);
        return mensaje ? { schema: mensaje } : null;
      }),
    },
    {
      validators: (grupo) =>
        rangoFechasValido(grupo.get('fechaDesde')?.value, grupo.get('fechaHasta')?.value)
          ? null
          : { rangoFechas: MENSAJES.rangoFechas },
    },
  );
}

export type JustificacionForm = ReturnType<typeof createJustificacionForm>;
export type JustificacionField = keyof JustificacionForm['controls'];
