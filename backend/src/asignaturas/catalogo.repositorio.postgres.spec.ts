import { cerrarPools, obtenerPool } from '../comun/postgres';
import {
  PostgresCatalogoRepositorio,
  normalizarCatalogo,
} from './catalogo.repositorio';

/**
 * Prueba contra un PostgreSQL real. Solo corre si defines TEST_DATABASE_URL (ver postgres.repositorio.spec.ts).
 * OJO: borra las tablas `asignaturas`, `coordinadores` y `carreras` para probar que se crean y migran solas.
 */
const URL = process.env.TEST_DATABASE_URL;
const describirSiHayBd = URL ? describe : describe.skip;

const CARRERAS = [
  { codigo: 'ENF', nombre: 'Enfermería' },
  { codigo: 'KIN', nombre: 'Kinesiología' },
];
const PLANAS = [
  { nrc: '42301', nombre: 'Fundamentos de Enfermería', carrera: 'ENF', coordinador: 'Daniela Vargas', coordinadorEmail: 'dvargas@ucn.cl' },
  { nrc: '42302', nombre: 'Enfermería Médico-Quirúrgica', carrera: 'ENF', coordinador: 'Daniela Vargas', coordinadorEmail: 'dvargas@ucn.cl' },
  { nrc: '43401', nombre: 'Biomecánica', carrera: 'KIN', coordinador: 'Javiera Contreras', coordinadorEmail: 'jcontreras@ucn.cl' },
];

describirSiHayBd('PostgresCatalogoRepositorio', () => {
  const pool = () => obtenerPool(URL!, false);
  const semilla = () => Promise.resolve(normalizarCatalogo(CARRERAS, PLANAS));
  const borrarTablas = () =>
    pool().query('DROP TABLE IF EXISTS asignaturas, coordinadores, carreras');

  afterAll(() => cerrarPools());

  it('crea las tablas, las llena con la semilla (un coordinador/a por correo) y no la repite', async () => {
    await borrarTablas();
    const catalogo = new PostgresCatalogoRepositorio(pool(), semilla);
    const datos = await catalogo.leer();
    expect(datos.carreras).toEqual(CARRERAS);
    expect(datos.coordinadores.map((c) => c.correo)).toEqual(['dvargas@ucn.cl', 'jcontreras@ucn.cl']);
    const daniela = datos.coordinadores[0].id;
    expect(datos.asignaturas.filter((a) => a.coordinadorId === daniela)).toHaveLength(2);

    // Borradas todas las asignaturas, al "reiniciar" (nueva instancia) NO vuelven a aparecer.
    for (const a of datos.asignaturas) {
      await catalogo.eliminarAsignatura(a.nrc);
    }
    expect((await new PostgresCatalogoRepositorio(pool(), semilla).leer()).asignaturas).toEqual([]);
  });

  it('la BD impide borrar un coordinador/a que todavía tiene asignaturas', async () => {
    await borrarTablas();
    const catalogo = new PostgresCatalogoRepositorio(pool(), semilla);
    const { coordinadores } = await catalogo.leer();
    await expect(catalogo.eliminarCoordinador(coordinadores[0].id)).rejects.toThrow();
  });

  it('migra la tabla del formato anterior conservando lo editado (no la semilla)', async () => {
    await borrarTablas();
    // Formato v1: el coordinador/a dentro de cada asignatura, en una columna JSON `datos`.
    await pool().query(`
      CREATE TABLE asignaturas (nrc text PRIMARY KEY, carrera text NOT NULL, datos text NOT NULL);
      CREATE INDEX asignaturas_carrera_idx ON asignaturas (carrera);
    `);
    const editadas = [
      { ...PLANAS[0], coordinadorEmail: 'nuevo.correo@ucn.cl' },
      { ...PLANAS[1], coordinadorEmail: 'NUEVO.correo@ucn.cl' }, // mismo correo con otras mayúsculas
      { nrc: '45001', nombre: 'Agregada en el panel', carrera: 'KIN', coordinador: 'Pedro Rojas', coordinadorEmail: 'projas@ucn.cl' },
    ];
    for (const a of editadas) {
      await pool().query('INSERT INTO asignaturas (nrc, carrera, datos) VALUES ($1, $2, $3)', [
        a.nrc,
        a.carrera,
        JSON.stringify(a),
      ]);
    }

    const datos = await new PostgresCatalogoRepositorio(pool(), semilla).leer();
    expect(datos.asignaturas.map((a) => a.nrc).sort()).toEqual(['42301', '42302', '45001']);
    expect(datos.coordinadores.map((c) => c.correo).sort()).toEqual([
      'nuevo.correo@ucn.cl',
      'projas@ucn.cl',
    ]);
    const columnas = await pool().query(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'asignaturas' ORDER BY ordinal_position",
    );
    expect(columnas.rows.map((r: { column_name: string }) => r.column_name)).toEqual([
      'nrc',
      'nombre',
      'carrera',
      'coordinador_id',
    ]);
  });
});
