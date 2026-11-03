import { cerrarPools, obtenerPool } from '../comun/postgres';
import type { AsignaturaCatalogo } from '../contrato';
import { PostgresCatalogoAsignaturas } from './fuente-asignaturas';

/**
 * Prueba contra un PostgreSQL real. Solo corre si defines TEST_DATABASE_URL (ver postgres.repositorio.spec.ts).
 * OJO: borra la tabla `asignaturas` para probar que se crea y se llena sola.
 */
const URL = process.env.TEST_DATABASE_URL;
const describirSiHayBd = URL ? describe : describe.skip;

const SEMILLA: AsignaturaCatalogo[] = [
  {
    nrc: '42301',
    nombre: 'Fundamentos de Enfermería',
    carrera: 'ENF',
    coordinador: 'Daniela Vargas',
    coordinadorEmail: 'a@example.com',
  },
  {
    nrc: '43401',
    nombre: 'Biomecánica',
    carrera: 'KIN',
    coordinador: 'Javiera Contreras',
    coordinadorEmail: 'b@example.com',
  },
];

describirSiHayBd('PostgresCatalogoAsignaturas', () => {
  const pool = () => obtenerPool(URL!, false);
  const semilla = () => Promise.resolve(SEMILLA);

  beforeAll(async () => {
    await pool().query('DROP TABLE IF EXISTS asignaturas');
  });

  afterAll(() => cerrarPools());

  it('crea la tabla y la llena con la semilla solo la primera vez', async () => {
    const catalogo = new PostgresCatalogoAsignaturas(pool(), semilla);
    expect((await catalogo.listar()).map((a) => a.nrc)).toEqual([
      '43401',
      '42301',
    ]);

    // Si se borran todas, al "reiniciar" (nueva instancia) NO vuelven a aparecer.
    await catalogo.eliminar('42301');
    await catalogo.eliminar('43401');
    const reiniciado = new PostgresCatalogoAsignaturas(pool(), semilla);
    expect(await reiniciado.listar()).toEqual([]);
  });

  it('guarda, edita y elimina', async () => {
    const catalogo = new PostgresCatalogoAsignaturas(pool(), semilla);
    await catalogo.guardar(SEMILLA[0]);
    await catalogo.guardar({ ...SEMILLA[0], coordinadorEmail: 'nuevo@example.com' });
    expect(await catalogo.listar()).toEqual([
      { ...SEMILLA[0], coordinadorEmail: 'nuevo@example.com' },
    ]);
    expect(await catalogo.eliminar('42301')).toBe(true);
    expect(await catalogo.eliminar('42301')).toBe(false);
  });
});
