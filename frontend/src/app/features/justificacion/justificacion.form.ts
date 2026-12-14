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
      correo: ['', campo('correo')],
      carrera: ['', campo('carrera')],
      /**
       * FormArray: una lista que crece y se achica (un control por asignatura agregada).
       * El validador va en el ARRAY completo (mínimo 1, sin repetidas), no en cada elemento.
       */
      codigos: fb.array<string>([], campo('codigos')),
      nombreProfesional: ['', campo('nombreProfesional')],
      fechaDesde: ['', campo('fechaDesde')],
      fechaHasta: ['', campo('fechaHasta')],
      declaracionVeraz: [false, campo('declaracionVeraz')],
      consentimientoDatos: [false, campo('consentimientoDatos')],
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
