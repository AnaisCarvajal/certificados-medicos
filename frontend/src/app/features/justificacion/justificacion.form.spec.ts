import { TestBed } from '@angular/core/testing';
import { NonNullableFormBuilder } from '@angular/forms';
import { JustificacionSchema, MENSAJES, MENSAJES_DOCUMENTO } from '@shared';
import { createJustificacionForm } from './justificacion.form';

function buildForm() {
  return createJustificacionForm(TestBed.inject(NonNullableFormBuilder));
}

describe('createJustificacionForm', () => {
  it('parte inválido con todos los campos obligatorios vacíos', () => {
    const form = buildForm();
    expect(form.invalid).toBe(true);
    expect(form.controls.nombreCompleto.errors).toEqual({ schema: MENSAJES.requerido });
    expect(form.controls.fechaHasta.valid).toBe(true);
  });

  it('valida el RUT con el mismo schema que el backend', () => {
    const form = buildForm();
    form.controls.rut.setValue('12.345.678-0');
    expect(form.controls.rut.errors).toEqual({ schema: MENSAJES.rut });
    form.controls.rut.setValue('12.345.678-5');
    expect(form.controls.rut.valid).toBe(true);
  });

  it('exige nombre y apellido', () => {
    const form = buildForm();
    form.controls.nombreProfesional.setValue('Juan');
    expect(form.controls.nombreProfesional.errors).toEqual({ schema: MENSAJES.nombreCorto });
    form.controls.nombreProfesional.setValue('Juan Soto');
    expect(form.controls.nombreProfesional.valid).toBe(true);
  });

  it('solo acepta un NRC de 5 dígitos y carreras de la lista', () => {
    const form = buildForm();
    form.controls.nrc.setValue('123');
    expect(form.controls.nrc.errors).toEqual({ schema: MENSAJES.nrc });
    form.controls.carrera.setValue('MEDICINA');
    expect(form.controls.carrera.errors).toEqual({ schema: MENSAJES.carrera });
  });

  it('rechaza una fecha hasta anterior a la fecha desde', () => {
    const form = buildForm();
    form.patchValue({ fechaDesde: '2026-09-20', fechaHasta: '2026-09-10' });
    expect(form.errors).toEqual({ rangoFechas: MENSAJES.rangoFechas });
    form.patchValue({ fechaHasta: '2026-09-21' });
    expect(form.errors).toBeNull();
  });

  it('solo acepta PDF como documento', () => {
    const form = buildForm();
    form.controls.documento.setValue(new File(['x'], 'certificado.docx'));
    expect(form.controls.documento.errors).toEqual({ schema: MENSAJES_DOCUMENTO.formato });
    form.controls.documento.setValue(new File(['%PDF'], 'certificado.pdf'));
    expect(form.controls.documento.valid).toBe(true);
  });

  it('produce datos normalizados que el backend acepta tal cual', () => {
    const form = buildForm();
    form.patchValue({
      nombreCompleto: '  Anaís   Rodríguez ',
      rut: '12.345.678-5',
      carrera: 'ICCI',
      nrc: '21345',
      nombreProfesional: 'Juan Soto',
      fechaDesde: '2026-09-10',
      tipoActividad: 'Cátedra',
    });
    const { documento, ...campos } = form.getRawValue();
    const datos = JustificacionSchema.parse(campos);
    expect(datos).toMatchObject({
      nombreCompleto: 'Anaís Rodríguez',
      rut: '12345678-5',
      fechaHasta: undefined,
    });
    expect(JustificacionSchema.parse(datos)).toEqual(datos);
  });
});
