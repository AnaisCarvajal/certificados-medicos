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
    expect(form.controls.codigos.errors).toEqual({ schema: MENSAJES.asignaturas });
    expect(form.controls.declaracionVeraz.errors).toEqual({ schema: MENSAJES.declaracion });
    expect(form.controls.fechaHasta.valid).toBe(true);
  });

  it('valida el RUT con el mismo schema que el backend', () => {
    const form = buildForm();
    form.controls.rut.setValue('12.345.678-0');
    expect(form.controls.rut.errors).toEqual({ schema: MENSAJES.rut });
    form.controls.rut.setValue('12.345.678-5');
    expect(form.controls.rut.valid).toBe(true);
  });

  it('solo acepta el correo institucional', () => {
    const form = buildForm();
    form.controls.correo.setValue('anais@gmail.com');
    expect(form.controls.correo.errors).toEqual({ schema: MENSAJES.correo });
    form.controls.correo.setValue('anais.rodriguez@alumnos.ucn.cl');
    expect(form.controls.correo.valid).toBe(true);
  });

  it('exige nombre y apellido', () => {
    const form = buildForm();
    form.controls.nombreProfesional.setValue('Juan');
    expect(form.controls.nombreProfesional.errors).toEqual({ schema: MENSAJES.nombreCorto });
    form.controls.nombreProfesional.setValue('Juan Soto');
    expect(form.controls.nombreProfesional.valid).toBe(true);
  });

  it('el FormArray de asignaturas exige al menos una y no acepta repetidas', () => {
    const fb = TestBed.inject(NonNullableFormBuilder);
    const form = createJustificacionForm(fb);
    const codigos = form.controls.codigos;
    codigos.push(fb.control('DCCL-07003'));
    expect(codigos.valid).toBe(true);
    codigos.push(fb.control('DCCL-07003'));
    expect(codigos.errors).toEqual({ schema: MENSAJES.asignaturaRepetida });
    codigos.removeAt(1);
    codigos.push(fb.control('NO VALIDO'));
    expect(codigos.errors).toEqual({ schema: MENSAJES.codigo });
    codigos.clear();
    expect(codigos.errors).toEqual({ schema: MENSAJES.asignaturas });
  });

  it('exige elegir una carrera (que exista en la BD lo valida el backend)', () => {
    const form = buildForm();
    form.controls.carrera.setValue('');
    expect(form.controls.carrera.errors).toEqual({ schema: MENSAJES.carrera });
    // Las opciones salen de GET /api/carreras: el formulario no tiene una lista fija para comparar.
    form.controls.carrera.setValue('ENF');
    expect(form.controls.carrera.errors).toBeNull();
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
    const fb = TestBed.inject(NonNullableFormBuilder);
    const form = createJustificacionForm(fb);
    form.controls.codigos.push(fb.control('21345'));
    form.controls.codigos.push(fb.control('21346'));
    form.patchValue({
      nombreCompleto: '  Anaís   Rodríguez ',
      rut: '12.345.678-5',
      correo: 'Anais.Rodriguez@alumnos.ucn.cl',
      carrera: 'ENF',
      nombreProfesional: 'Juan Soto',
      fechaDesde: '2026-09-10',
      declaracionVeraz: true,
      consentimientoDatos: true,
    });
    const { documento, ...campos } = form.getRawValue();
    const datos = JustificacionSchema.parse(campos);
    expect(datos).toMatchObject({
      nombreCompleto: 'Anaís Rodríguez',
      rut: '12345678-5',
      correo: 'anais.rodriguez@alumnos.ucn.cl',
      codigos: ['21345', '21346'],
      fechaHasta: undefined,
    });
    expect(JustificacionSchema.parse(datos)).toEqual(datos);
  });
});
