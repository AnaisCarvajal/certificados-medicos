import {
  AsignaturaEntradaSchema,
  AsignaturaJustificadaSchema,
  JustificacionSchema,
  MENSAJES,
  erroresPorCampo,
  esCorreoInstitucional,
  etapaLicencia,
  formatearRut,
  normalizarRut,
  rangosSeTraslapan,
  tieneFirmaPdf,
} from './contrato';

const VALIDO = {
  nombreCompleto: '  Anaís   Rodríguez ',
  rut: '12.345.678-5',
  correo: ' Anais.Rodriguez@Alumnos.UCN.cl ',
  // Las carreras viven en la BD: el contrato solo exige un código (que exista lo valida el backend).
  carrera: 'ENF',
  codigos: ['21345', '21346'],
  nombreProfesional: 'Dra. María Fernández',
  fechaDesde: '2026-09-10',
  fechaHasta: '',
  declaracionVeraz: true,
  consentimientoDatos: true,
};

describe('contrato compartido', () => {
  it('normaliza el RUT, el correo y los espacios', () => {
    const datos = JustificacionSchema.parse(VALIDO);
    expect(datos.rut).toBe('12345678-5');
    expect(datos.correo).toBe('anais.rodriguez@alumnos.ucn.cl');
    expect(datos.nombreCompleto).toBe('Anaís Rodríguez');
    expect(datos.codigos).toEqual(['21345', '21346']);
    expect(datos.fechaHasta).toBeUndefined();
    expect(datos.motivo).toBe('CERTIFICADO_MEDICO');
    expect(formatearRut(datos.rut)).toBe('12.345.678-5');
    expect(normalizarRut('7.654.321-k')).toBe('7654321-K');
  });

  it('entrega errores por campo con los mismos mensajes que ve el formulario', () => {
    const resultado = JustificacionSchema.safeParse({
      ...VALIDO,
      rut: '12.345.678-0',
      codigos: ['NO VALIDO'],
      fechaHasta: '2026-09-01',
    });
    expect(resultado.success).toBe(false);
    expect(erroresPorCampo(resultado.error!)).toEqual({
      rut: MENSAJES.rut,
      codigos: MENSAJES.codigo,
      fechaHasta: MENSAJES.rangoFechas,
    });
    const soloFechas = JustificacionSchema.safeParse({
      ...VALIDO,
      fechaHasta: '2026-09-01',
    });
    expect(erroresPorCampo(soloFechas.error!)).toEqual({
      fechaHasta: MENSAJES.rangoFechas,
    });
  });

  it('exige al menos una asignatura y no acepta repetidas', () => {
    const errores = (codigos: unknown) => {
      const resultado = JustificacionSchema.shape.codigos.safeParse(codigos);
      return resultado.success ? null : resultado.error.issues[0]?.message;
    };
    expect(errores([])).toBe(MENSAJES.asignaturas);
    expect(errores(undefined)).toBe(MENSAJES.asignaturas);
    expect(errores(['21345', '21345'])).toBe(MENSAJES.asignaturaRepetida);
    expect(errores(['21345'])).toBeNull();
  });

  it('solo acepta el correo institucional de estudiantes', () => {
    expect(esCorreoInstitucional('anais.rodriguez@alumnos.ucn.cl')).toBe(true);
    expect(esCorreoInstitucional('  ANAIS@ALUMNOS.UCN.CL ')).toBe(true);
    expect(esCorreoInstitucional('anais@gmail.com')).toBe(false);
    expect(esCorreoInstitucional('anais@ucn.cl')).toBe(false);
    expect(esCorreoInstitucional('@alumnos.ucn.cl')).toBe(false);
    expect(esCorreoInstitucional('a b@alumnos.ucn.cl')).toBe(false);
    expect(esCorreoInstitucional('anais@alumnos.ucn.cl.falso.com')).toBe(false);
  });

  it('exige marcar la declaración y el consentimiento', () => {
    const resultado = JustificacionSchema.safeParse({
      ...VALIDO,
      declaracionVeraz: false,
      consentimientoDatos: undefined,
    });
    expect(erroresPorCampo(resultado.error!)).toEqual({
      declaracionVeraz: MENSAJES.declaracion,
      consentimientoDatos: MENSAJES.consentimiento,
    });
  });

  it('el código de asignatura acepta el formato de Banner y lo deja en mayúsculas', () => {
    const asignatura = (codigo: string) =>
      AsignaturaEntradaSchema.safeParse({ codigo, nombre: 'X', carreras: ['ENF'], coordinadorId: null });
    expect(asignatura(' dccl-07003 ').data?.codigo).toBe('DCCL-07003');
    expect(asignatura('42301').success).toBe(true); // los NRC de prueba anteriores siguen siendo válidos
    expect(asignatura('NO VALIDO').success).toBe(false);
    expect(asignatura('A').success).toBe(false);
  });

  it('lee las justificaciones guardadas antes del cambio (asignatura con `nrc`)', () => {
    const antigua = AsignaturaJustificadaSchema.parse({
      nrc: '42301',
      nombre: 'Fundamentos de Enfermería',
      coordinador: 'Daniela Vargas',
      coordinadorEmail: 'a@example.com',
      notificacion: { enviada: true, enviadaEn: '2026-09-10T11:00:00.000Z' },
    });
    expect(antigua).toMatchObject({ codigo: '42301', nombre: 'Fundamentos de Enfermería' });
    expect(antigua).not.toHaveProperty('nrc');
  });

  it('reconoce la firma de un PDF', () => {
    expect(tieneFirmaPdf(new TextEncoder().encode('%PDF-1.7\n...'))).toBe(true);
    expect(tieneFirmaPdf(new TextEncoder().encode('GIF89a'))).toBe(false);
  });
});

describe('fechas de licencia', () => {
  it('detecta rangos que se traslapan (un día o varios)', () => {
    expect(
      rangosSeTraslapan('2026-09-01', '2026-09-03', '2026-09-03', '2026-09-05'),
    ).toBe(true);
    expect(
      rangosSeTraslapan('2026-09-01', '2026-09-03', '2026-09-04', undefined),
    ).toBe(false);
    expect(
      rangosSeTraslapan('2026-09-02', undefined, '2026-09-01', '2026-09-03'),
    ).toBe(true);
  });

  it('decide la etapa de la licencia respecto de hoy', () => {
    const hoy = '2026-09-10';
    expect(etapaLicencia('2026-09-11', '2026-09-12', hoy)).toBe('futura');
    expect(etapaLicencia('2026-09-10', undefined, hoy)).toBe('en-curso');
    expect(etapaLicencia('2026-09-08', '2026-09-10', hoy)).toBe('en-curso');
    expect(etapaLicencia('2026-09-08', '2026-09-09', hoy)).toBe('terminada');
    expect(etapaLicencia('2026-09-09', undefined, hoy)).toBe('terminada');
  });
});
