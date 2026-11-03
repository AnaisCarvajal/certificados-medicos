import { crearPdfTexto } from '../../test/pdf-de-prueba';
import { AsignaturasService } from '../asignaturas/asignaturas.service';
import { MemoriaCatalogoAsignaturas } from '../asignaturas/fuente-asignaturas';
import type { Configuracion } from '../config/configuracion';
import type { JustificacionDatos } from '../contrato';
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
  nrcs: ['42301'],
  nombreProfesional: 'Juan Soto',
  fechaDesde: '2026-09-10',
  fechaHasta: '2026-09-11',
  declaracionVeraz: true,
  consentimientoDatos: true,
} as JustificacionDatos;

const PDF = crearPdfTexto(['CERTIFICADO MEDICO']);

function servicio(lectura: Lectura, revisionManual: boolean) {
  const config = {
    verificacion: {
      confianzaMinimaOcr: 50,
      confianzaParaRechazar: 75,
      maxPaginasOcr: 3,
      revisionManual,
    },
  } as Configuracion;
  const catalogo = new MemoriaCatalogoAsignaturas(() =>
    Promise.resolve([
      {
        nrc: '42301',
        nombre: 'Fundamentos de Enfermería',
        carrera: 'ENF',
        coordinador: 'Daniela Vargas',
        coordinadorEmail: 'a@example.com',
      },
    ]),
  );
  const repositorio = new MemoriaJustificacionesRepositorio();
  return {
    repositorio,
    servicio: new JustificacionesService(
      config,
      repositorio,
      new AlmacenEnMemoria(),
      new LectorFijo(lectura),
      new AsignaturasService(catalogo),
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
