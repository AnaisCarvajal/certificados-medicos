import { cerrarPools, obtenerPool } from '../comun/postgres';
import { PostgresAdministradorRepositorio } from './administrador.repositorio';

/** Prueba contra un PostgreSQL real. Solo corre si defines TEST_DATABASE_URL (ver postgres.repositorio.spec.ts). */
const URL = process.env.TEST_DATABASE_URL;
const describirSiHayBd = URL ? describe : describe.skip;

describirSiHayBd('PostgresAdministradorRepositorio', () => {
  const pool = () => obtenerPool(URL!, false);

  afterAll(() => cerrarPools());

  it('crea la tabla, guarda la única cuenta y la reemplaza al cambiar la contraseña', async () => {
    await pool().query('DROP TABLE IF EXISTS administradores');
    const repositorio = new PostgresAdministradorRepositorio(pool());
    expect(await repositorio.obtener()).toBeNull();

    await repositorio.guardar({ usuario: 'admin', claveHash: 'scrypt:hash-1', actualizadaEn: '2026-12-14T10:00:00.000Z' });
    await repositorio.guardar({ usuario: 'admin', claveHash: 'scrypt:hash-2', actualizadaEn: '2026-12-15T10:00:00.000Z' });
    expect(await repositorio.obtener()).toEqual({
      usuario: 'admin',
      claveHash: 'scrypt:hash-2',
      actualizadaEn: '2026-12-15T10:00:00.000Z',
    });
    const { rows } = await pool().query('SELECT count(*)::int AS n FROM administradores');
    expect(rows[0].n).toBe(1);
  });
});
