import {
  MENSAJES_RECHAZO,
  decidirEstado,
  extraerDiasReposo,
  extraerFechas,
  extraerRuts,
  fechasCoinciden,
  rutAparece,
  verificarCertificado,
} from './verificador';
import { nombreAparece, palabras } from './texto';

const CERTIFICADO = `
  CLÍNICA SAN JOSÉ
  CERTIFICADO MÉDICO
  Dra. María José Fernández Lagos certifica que el paciente
  ANAÍS VALENTINA RODRÍGUEZ PÉREZ, RUT 12.345.678-5, fue atendida el 10/09/2026
  y requiere reposo por tres (3) días.
  Antofagasta, 10 de septiembre de 2026
`;

const DATOS = {
  nombreCompleto: 'Anais Rodriguez',
  rut: '12345678-5',
  nombreProfesional: 'María Fernández',
  fechaDesde: '2026-09-10',
  fechaHasta: '2026-09-12',
};

const UMBRALES = {
  confianzaMinimaOcr: 50,
  confianzaParaRechazar: 75,
  revisionManual: true,
};
/** Como está configurado hoy: sin revisión manual, todo lo dudoso se rechaza con su motivo. */
const SIN_REVISION = { ...UMBRALES, revisionManual: false };

describe('extracción', () => {
  it('encuentra fechas en distintos formatos', () => {
    expect(
      extraerFechas(
        '10/09/2026, 11-9-26, 2026-09-12, 13 de septiembre del 2026, 14 sept. 2026',
      ),
    ).toEqual([
      '2026-09-10',
      '2026-09-11',
      '2026-09-12',
      '2026-09-13',
      '2026-09-14',
    ]);
  });

  it('ignora fechas imposibles y el RUT', () => {
    expect(extraerFechas('31/02/2026 RUT 12.345.678-5')).toEqual([]);
  });

  it('encuentra días de reposo en número o palabra', () => {
    expect(extraerDiasReposo('reposo por 5 días')).toEqual([5]);
    expect(extraerDiasReposo('reposo de tres (3) dias')).toEqual([3]);
  });

  it('reconoce el RUT con o sin puntos', () => {
    expect(rutAparece('12345678-5', 'RUT: 12.345.678-5')).toBe(true);
    expect(rutAparece('12345678-5', 'RUT 12345678-5')).toBe(true);
    expect(rutAparece('12345678-5', 'RUT 112345678-5')).toBe(false);
  });

  it('tolera tildes, mayúsculas y un error de OCR en los nombres', () => {
    const texto = new Set(palabras('ANAIS VALENTINA RODRIGUES PEREZ'));
    expect(nombreAparece('Anaís Rodríguez', texto)).toBe(true);
    expect(nombreAparece('Carlos Muñoz', texto)).toBe(false);
  });
});

describe('fechasCoinciden', () => {
  it('acepta fecha de inicio + días de reposo', () => {
    expect(
      fechasCoinciden(['2026-09-10'], [3], '2026-09-10', '2026-09-12'),
    ).toBe(true);
    expect(
      fechasCoinciden(['2026-09-10'], [3], '2026-09-10', '2026-09-13'),
    ).toBe(false);
  });

  it('acepta un rango explícito "desde … hasta …" solo si coincide exactamente', () => {
    const fechas = ['2026-10-30', '2026-11-11'];
    expect(fechasCoinciden(fechas, [], '2026-10-30', '2026-11-11')).toBe(true);
    // El certificado dice hasta el 11: poner hasta el 9 (o desde después) no coincide.
    expect(fechasCoinciden(fechas, [], '2026-10-30', '2026-11-09')).toBe(false);
    expect(fechasCoinciden(fechas, [], '2026-11-02', '2026-11-11')).toBe(false);
  });

  it('acepta un día exacto', () => {
    expect(
      fechasCoinciden(['2026-09-10'], [], '2026-09-10', '2026-09-10'),
    ).toBe(true);
  });

  it('no usa fechas muy lejanas (p. ej. fecha de nacimiento) para armar rangos', () => {
    expect(
      fechasCoinciden(
        ['2005-01-01', '2026-09-30'],
        [],
        '2005-01-01',
        '2026-09-30',
      ),
    ).toBe(false);
  });
});

describe('verificarCertificado + decidirEstado', () => {
  it('aprueba un certificado que coincide', () => {
    const resultado = verificarCertificado(CERTIFICADO, DATOS);
    expect(resultado.criterios).toEqual({
      nombreAlumno: true,
      rutAlumno: true,
      profesional: true,
      fechas: true,
      documentoMedico: true,
    });
    expect(
      decidirEstado(
        { texto: CERTIFICADO, metodo: 'texto', confianza: 100 },
        resultado,
        UMBRALES,
      ).estado,
    ).toBe('APROBADA');
  });

  it('rechaza indicando qué falta cuando el documento es legible', () => {
    const resultado = verificarCertificado(CERTIFICADO, {
      ...DATOS,
      nombreProfesional: 'Pedro Pérez Soto',
    });
    const decision = decidirEstado(
      { texto: CERTIFICADO, metodo: 'texto', confianza: 100 },
      resultado,
      UMBRALES,
    );
    expect(decision.estado).toBe('RECHAZADA');
    expect(decision.observaciones).toEqual([
      expect.stringContaining('Pedro Pérez Soto'),
    ]);
  });

  it('manda a revisión si el OCR no es confiable', () => {
    const resultado = verificarCertificado(CERTIFICADO, {
      ...DATOS,
      nombreProfesional: 'Pedro Pérez Soto',
    });
    expect(
      decidirEstado(
        { texto: CERTIFICADO, metodo: 'ocr', confianza: 60 },
        resultado,
        UMBRALES,
      ).estado,
    ).toBe('EN_REVISION');
    expect(
      decidirEstado(
        { texto: 'x', metodo: 'ocr', confianza: 90 },
        resultado,
        UMBRALES,
      ).estado,
    ).toBe('EN_REVISION');
  });
});

describe('RUT del certificado', () => {
  it('extrae solo RUTs con dígito verificador válido y con guion', () => {
    expect(
      extraerRuts(
        'Paciente RUT 12.345.678-5, médico RUN 7.654.321-6, otro 7.654.321-K. Folio 12345678-0. Fono 987654321.',
      ),
    ).toEqual(['12345678-5', '7654321-6']);
    expect(extraerRuts('RUT: 12 345 678 - 5')).toEqual(['12345678-5']);
    expect(extraerRuts('Sin RUT, solo el folio 2026-0915')).toEqual([]);
  });

  it('manda a revisión si el certificado trae otro RUT y no el del estudiante', () => {
    const resultado = verificarCertificado(CERTIFICADO, {
      ...DATOS,
      rut: '11111111-1',
    });
    expect(resultado.rutDistinto).toBe(true);
    const decision = decidirEstado(
      { texto: CERTIFICADO, metodo: 'texto', confianza: 100 },
      resultado,
      UMBRALES,
    );
    expect(decision.estado).toBe('EN_REVISION');
    // Al estudiante no se le dice el motivo: así no aprende a esquivar el control.
    expect(decision.observaciones.join(' ')).not.toContain('RUT');
  });

  it('aprueba si el certificado no trae RUT (muchos no lo traen)', () => {
    const sinRut = CERTIFICADO.replace(', RUT 12.345.678-5', '');
    const resultado = verificarCertificado(sinRut, {
      ...DATOS,
      rut: '11111111-1',
    });
    expect(resultado.rutDistinto).toBe(false);
    expect(
      decidirEstado(
        { texto: sinRut, metodo: 'texto', confianza: 100 },
        resultado,
        UMBRALES,
      ).estado,
    ).toBe('APROBADA');
  });

  it('aprueba si aparecen el RUT del estudiante y el del profesional', () => {
    const conMedico = `${CERTIFICADO}\n  Dra. María Fernández, RUT 7.654.321-6`;
    const resultado = verificarCertificado(conMedico, DATOS);
    expect(resultado.rutDistinto).toBe(false);
    expect(
      decidirEstado(
        { texto: conMedico, metodo: 'texto', confianza: 100 },
        resultado,
        UMBRALES,
      ).estado,
    ).toBe('APROBADA');
  });
});

describe('sin revisión manual (REVISION_MANUAL=false)', () => {
  it('rechaza un certificado ilegible explicando qué hacer', () => {
    const resultado = verificarCertificado('x', DATOS);
    expect(
      decidirEstado(
        { texto: 'x', metodo: 'ocr', confianza: 90 },
        resultado,
        SIN_REVISION,
      ),
    ).toEqual({
      estado: 'RECHAZADA',
      legible: false,
      observaciones: [MENSAJES_RECHAZO.ilegible],
    });
  });

  it('rechaza si el certificado trae otro RUT, diciendo por qué', () => {
    const resultado = verificarCertificado(CERTIFICADO, {
      ...DATOS,
      rut: '11111111-1',
    });
    const decision = decidirEstado(
      { texto: CERTIFICADO, metodo: 'texto', confianza: 100 },
      resultado,
      SIN_REVISION,
    );
    expect(decision.estado).toBe('RECHAZADA');
    expect(decision.observaciones).toEqual([MENSAJES_RECHAZO.rutDistinto]);
  });

  it('con OCR dudoso rechaza con lo que falta y sugiere una foto más nítida', () => {
    const resultado = verificarCertificado(CERTIFICADO, {
      ...DATOS,
      nombreProfesional: 'Pedro Pérez Soto',
    });
    const decision = decidirEstado(
      { texto: CERTIFICADO, metodo: 'ocr', confianza: 60 },
      resultado,
      SIN_REVISION,
    );
    expect(decision.estado).toBe('RECHAZADA');
    expect(decision.observaciones[0]).toContain('Pedro Pérez Soto');
    expect(decision.observaciones).toContain(MENSAJES_RECHAZO.fotoPocoClara);
  });

  it('sigue aprobando lo que está todo correcto', () => {
    const resultado = verificarCertificado(CERTIFICADO, DATOS);
    expect(
      decidirEstado(
        { texto: CERTIFICADO, metodo: 'ocr', confianza: 80 },
        resultado,
        SIN_REVISION,
      ).estado,
    ).toBe('APROBADA');
  });
});
