import { cerrarPools, obtenerPool } from '../comun/postgres';
import type { RegistroJustificacion } from '../contrato';
import {
  PostgresAlmacenDocumentos,
  PostgresJustificacionesRepositorio,
} from './postgres.repositorio';

/**
 * Prueba contra un PostgreSQL real. Solo corre si defines TEST_DATABASE_URL, por ejemplo con el
 * docker-compose del proyecto:
 *   docker compose up -d bd
 *   $env:TEST_DATABASE_URL="postgres://justificaciones:justificaciones@localhost:5432/justificaciones"   (PowerShell)
 *   npm test -- postgres
 */
const URL = process.env.TEST_DATABASE_URL;
const describirSiHayBd = URL ? describe : describe.skip;

function registro(
  id: string,
  estado: RegistroJustificacion['estado'],
  sha256: string,
): RegistroJustificacion {
  return {
    id,
    creadaEn: new Date().toISOString(),
    actualizadaEn: new Date().toISOString(),
    estado,
    motivo: 'CERTIFICADO_MEDICO',
    alumno: {
      nombreCompleto: 'Anaís Rodríguez',
      rut: '12345678-5',
      correo: 'anais@alumnos.ucn.cl',
    },
    carrera: 'ENF',
    asignaturas: [
      {
        codigo: 'ENF-301',
        nombre: 'Fundamentos de Enfermería',
        coordinador: 'Daniela Vargas',
        coordinadorEmail: 'a@example.com',
        notificacion: { enviada: false },
      },
    ],
    fechaDesde: '2026-09-10',
    nombreProfesional: 'Juan Soto',
    verificacion: {
      metodo: 'texto',
      confianza: 100,
      legible: true,
      criterios: {
        nombreAlumno: true,
        rutAlumno: true,
        profesional: true,
        fechas: true,
        documentoMedico: true,
      },
      fechasEncontradas: ['2026-09-10'],
    },
    documento: { sha256, bytes: 10 },
    observaciones: [],
    notasInternas: [],
    aceptaciones: {
      version: '2026-10',
      declaracionVeraz: true,
      consentimientoDatos: true,
      aceptadasEn: new Date().toISOString(),
    },
  };
}

describirSiHayBd('PostgreSQL', () => {
  const prefijo = `prueba-${Date.now()}`;
  let repositorio: PostgresJustificacionesRepositorio;
  let almacen: PostgresAlmacenDocumentos;

  beforeAll(() => {
    const pool = obtenerPool(URL!, false);
    repositorio = new PostgresJustificacionesRepositorio(pool);
    almacen = new PostgresAlmacenDocumentos(pool);
  });

  afterAll(async () => {
    await obtenerPool(URL!, false).query(
      'DELETE FROM justificaciones WHERE id LIKE $1',
      [`${prefijo}%`],
    );
    await cerrarPools();
  });

  it('guarda, actualiza y lista justificaciones', async () => {
    const a = registro(`${prefijo}-a`, 'APROBADA', `${prefijo}-hash`);
    await repositorio.guardar(a);
    await repositorio.guardar(
      registro(`${prefijo}-b`, 'EN_REVISION', `${prefijo}-otro`),
    );

    expect(await repositorio.buscarPorId(a.id)).toEqual(a);
    expect(await repositorio.buscarPorId('no-existe')).toBeUndefined();

    a.asignaturas[0].notificacion = { enviada: true, enviadaEn: a.creadaEn };
    await repositorio.guardar(a);
    expect(
      (await repositorio.buscarPorId(a.id))?.asignaturas[0].notificacion
        .enviada,
    ).toBe(true);

    const aprobadas = await repositorio.listar({ estado: 'APROBADA' });
    expect(aprobadas.map((r) => r.id)).toContain(a.id);
    expect(aprobadas.map((r) => r.id)).not.toContain(`${prefijo}-b`);
    expect(
      (await repositorio.buscarPorHashDocumento(`${prefijo}-hash`)).map(
        (r) => r.id,
      ),
    ).toEqual([a.id]);
  });

  it('borra una justificación por id', async () => {
    const r = registro(`${prefijo}-borrar`, 'RECHAZADA', `${prefijo}-x`);
    await repositorio.guardar(r);
    expect(await repositorio.eliminar(r.id)).toBe(true);
    expect(await repositorio.eliminar(r.id)).toBe(false);
    expect(await repositorio.buscarPorId(r.id)).toBeUndefined();
    // (eliminarTodas no se prueba aquí: borraría los datos de la BD que uses para probar).
  });

  it('guarda, lee y borra el PDF en revisión', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.7 prueba');
    const referencia = await almacen.guardar(`${prefijo}-doc`, pdf);
    expect(new Uint8Array(await almacen.leer(referencia))).toEqual(pdf);
    await almacen.eliminar(referencia);
    await expect(almacen.leer(referencia)).rejects.toThrow('no encontrado');
  });
});
