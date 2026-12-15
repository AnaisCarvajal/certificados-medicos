import { crearPdfTexto } from '../../test/pdf-de-prueba';
import { catalogoDePrueba } from '../../test/catalogo-de-prueba';
import type { Configuracion } from '../config/configuracion';
import { type JustificacionDatos, hoyEn, sumarDias } from '../contrato';
import { LectorDocumento } from '../verificacion/lector-documento';
import { type Lectura, NOTAS_REVISION } from '../verificacion/verificador';
import { AlmacenDocumentos } from './almacen-documentos';
import { MemoriaJustificacionesRepositorio } from './justificaciones.repositorio';
import { JustificacionesService } from './justificaciones.service';

/** Devuelve siempre la misma lectura (simula una foto leída por OCR). */
class LectorFijo extends LectorDocumento {
  constructor(private readonly lectura: Lectura) {
    super();
  }
  leer = () => Promise.resolve(this.lectura);
  leerConOcr = () => Promise.resolve(this.lectura);
}

class AlmacenEnMemoria extends AlmacenDocumentos {
  guardar = (id: string) => Promise.resolve(`${id}.pdf`);
  leer = () => Promise.resolve(Buffer.from(''));
  eliminar = () => Promise.resolve();
}

const DATOS: JustificacionDatos = {
  motivo: 'CERTIFICADO_MEDICO',
  nombreCompleto: 'Anaís Rodríguez Pérez',
  rut: '12345678-5',
  correo: 'anais.rodriguez@alumnos.ucn.cl',
  carrera: 'ENF',
  codigos: ['ENF-301'],
  nombreProfesional: 'Juan Soto',
  fechaDesde: '2026-09-10',
  fechaHasta: '2026-09-11',
  declaracionVeraz: true,
  consentimientoDatos: true,
} as JustificacionDatos;

const PDF = crearPdfTexto(['CERTIFICADO MEDICO']);

function servicio(
  lectura: Lectura,
  revisionManual: boolean,
  plazoEnvioDias: number | null = null,
) {
  const config = {
    verificacion: {
      confianzaMinimaOcr: 50,
      confianzaParaRechazar: 75,
      maxPaginasOcr: 3,
      revisionManual,
      plazoEnvioDias,
    },
    notificaciones: { zonaHoraria: 'America/Santiago' },
  } as Configuracion;
  const catalogo = catalogoDePrueba([
    {
      codigo: 'ENF-301',
      nombre: 'Fundamentos de Enfermería',
      carrera: 'ENF',
      coordinador: 'Daniela Vargas',
      coordinadorEmail: 'a@example.com',
    },
  ]);
  const repositorio = new MemoriaJustificacionesRepositorio();
  return {
    repositorio,
    servicio: new JustificacionesService(
      config,
      repositorio,
      new AlmacenEnMemoria(),
      new LectorFijo(lectura),
      catalogo.servicio,
    ),
  };
}

describe('JustificacionesService: alertas para quien revisa', () => {
  // Foto leída por OCR con confianza media, sin el nombre del profesional.
  const FOTO_SIN_PROFESIONAL: Lectura = {
    metodo: 'ocr',
    confianza: 60,
    texto:
      'CENTRO MEDICO NORTE. CERTIFICADO MEDICO. Se certifica que la paciente Anais Rodriguez Perez ' +
      'fue atendida el 10/09/2026 y requiere reposo por 2 dias.',
  };

  const archivo = {
    buffer: PDF,
    size: PDF.byteLength,
    originalname: 'c.pdf',
    mimetype: 'application/pdf',
  };

  it('con revisión manual, el caso dudoso llega con alertas en lenguaje simple (sin términos técnicos)', async () => {
    const { servicio: s, repositorio } = servicio(FOTO_SIN_PROFESIONAL, true);
    const { id, estado } = await s.crear(DATOS, archivo);
    expect(estado).toBe('EN_REVISION');
    const registro = await repositorio.buscarPorId(id!);
    expect(registro?.notasInternas).toEqual([
      NOTAS_REVISION.lecturaDudosa,
      NOTAS_REVISION.faltantes.profesional,
    ]);
    expect(registro?.notasInternas.join(' ')).not.toMatch(/OCR|confianza|Juan Soto/i);
  });

  it('sin revisión manual, el mismo caso se rechaza y no se guarda (no hay alertas que mostrar)', async () => {
    const { servicio: s, repositorio } = servicio(FOTO_SIN_PROFESIONAL, false);
    const { id, estado } = await s.crear(DATOS, archivo);
    expect(estado).toBe('RECHAZADA');
    expect(id).toBeUndefined();
    expect(await repositorio.listar()).toEqual([]);
  });
});

describe('JustificacionesService: plazo de 48 horas', () => {
  const LECTURA: Lectura = { metodo: 'texto', confianza: 100, texto: 'CERTIFICADO MEDICO' };
  const archivo = {
    buffer: PDF,
    size: PDF.byteLength,
    originalname: 'c.pdf',
    mimetype: 'application/pdf',
  };
  const hoy = hoyEn('America/Santiago');
  const licencia = (desde: string, hasta?: string) => ({ ...DATOS, fechaDesde: desde, fechaHasta: hasta });

  it('acepta hasta 2 días después del último día de licencia', async () => {
    const { servicio: s } = servicio(LECTURA, false, 2);
    await expect(s.crear(licencia(sumarDias(hoy, -5), sumarDias(hoy, -2)), archivo)).resolves.toBeDefined();
    await expect(s.crear(licencia(sumarDias(hoy, 1)), archivo)).resolves.toBeDefined();
  });

  it('fuera de plazo se rechaza explicando por qué y no guarda nada', async () => {
    const { servicio: s, repositorio } = servicio(LECTURA, true, 2);
    const hasta = sumarDias(hoy, -3);
    for (const datos of [licencia(sumarDias(hoy, -5), hasta), licencia(hasta)]) {
      const resultado = await s.crear(datos, archivo);
      expect(resultado.estado).toBe('RECHAZADA');
      expect(resultado.id).toBeUndefined();
      expect(resultado.observaciones.join(' ')).toContain('48 horas');
    }
    expect(await repositorio.listar()).toEqual([]);
  });
});
