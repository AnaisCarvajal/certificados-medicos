import {
  JustificacionSchema,
  erroresPorCampo,
  formatearRut,
  normalizarRut,
  tieneFirmaPdf,
} from './contrato';

const VALIDO = {
  nombreCompleto: '  Anaís   Rodríguez ',
  rut: '12.345.678-5',
  carrera: 'ICCI',
  nrc: '21345',
  nombreProfesional: 'Dra. María Fernández',
  fechaDesde: '2026-09-10',
  fechaHasta: '',
  tipoActividad: 'Cátedra',
};

describe('contrato compartido', () => {
  it('normaliza el RUT y los espacios', () => {
    const datos = JustificacionSchema.parse(VALIDO);
    expect(datos.rut).toBe('12345678-5');
    expect(datos.nombreCompleto).toBe('Anaís Rodríguez');
    expect(datos.fechaHasta).toBeUndefined();
    expect(datos.motivo).toBe('CERTIFICADO_MEDICO');
    expect(formatearRut(datos.rut)).toBe('12.345.678-5');
    expect(normalizarRut('7.654.321-k')).toBe('7654321-K');
  });

  it('entrega errores por campo con los mismos mensajes que ve el formulario', () => {
    const resultado = JustificacionSchema.safeParse({
      ...VALIDO,
      rut: '12.345.678-0',
      nrc: '123',
      fechaHasta: '2026-09-01',
    });
    expect(resultado.success).toBe(false);
    expect(erroresPorCampo(resultado.error!)).toEqual({
      rut: 'Ingresa un RUT válido, por ejemplo 12.345.678-5',
      nrc: 'Escoge una asignatura de la lista',
      fechaHasta: 'La fecha hasta no puede ser anterior a la fecha desde',
    });
    const soloFechas = JustificacionSchema.safeParse({
      ...VALIDO,
      fechaHasta: '2026-09-01',
    });
    expect(erroresPorCampo(soloFechas.error!)).toEqual({
      fechaHasta: 'La fecha hasta no puede ser anterior a la fecha desde',
    });
  });

  it('reconoce la firma de un PDF', () => {
    expect(tieneFirmaPdf(new TextEncoder().encode('%PDF-1.7\n...'))).toBe(true);
    expect(tieneFirmaPdf(new TextEncoder().encode('GIF89a'))).toBe(false);
  });
});
