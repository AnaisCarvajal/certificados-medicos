import { cerrarPools, obtenerPool } from '../comun/postgres';
import {
  PostgresCatalogoRepositorio,
  normalizarCatalogo,
} from './catalogo.repositorio';

/**
 * Prueba contra un PostgreSQL real. Solo corre si defines TEST_DATABASE_URL (ver postgres.repositorio.spec.ts).
 * OJO: borra las tablas del catálogo para probar que se crean y migran solas.
 */
const URL = process.env.TEST_DATABASE_URL;
const describirSiHayBd = URL ? describe : describe.skip;

const CARRERAS = [
  { codigo: 'ENF', nombre: 'Enfermería', codigoBanner: '8516' },
  { codigo: 'KIN', nombre: 'Kinesiología', codigoBanner: '8906' },
];
const PLANAS = [
  { codigo: 'ENF-301', nombre: 'Fundamentos de Enfermería', carrera: 'ENF', coordinador: 'Daniela Vargas', coordinadorEmail: 'dvargas@ucn.cl' },
  { codigo: 'ENF-302', nombre: 'Enfermería Médico-Quirúrgica', carrera: 'ENF', coordinador: 'Daniela Vargas', coordinadorEmail: 'dvargas@ucn.cl' },
  { codigo: 'KIN-401', nombre: 'Biomecánica', carrera: 'KIN', coordinador: 'Javiera Contreras', coordinadorEmail: 'jcontreras@ucn.cl' },
];

describirSiHayBd('PostgresCatalogoRepositorio', () => {
  const pool = () => obtenerPool(URL!, false);
  const semilla = () => Promise.resolve(normalizarCatalogo(CARRERAS, PLANAS));
  const borrarTablas = () =>
    pool().query('DROP TABLE IF EXISTS asignatura_carreras, asignaturas, coordinadores, carreras');
  const columnas = async (tabla: string) =>
    (
      await pool().query(
        'SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position',
        [tabla],
      )
    ).rows.map((r: { column_name: string }) => r.column_name);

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
      await catalogo.eliminarAsignatura(a.codigo);
    }
    expect((await new PostgresCatalogoRepositorio(pool(), semilla).leer()).asignaturas).toEqual([]);
  });

  it('una asignatura puede estar en varias carreras (con su semestre) y sin coordinador/a', async () => {
    await borrarTablas();
    const catalogo = new PostgresCatalogoRepositorio(pool(), semilla);
    const compartida = {
      codigo: 'DCSP-00210',
      nombre: 'Salud Pública',
      coordinadorId: null,
      carreras: [
        { carrera: 'ENF', semestre: 3 },
        { carrera: 'KIN', semestre: 4 },
      ],
    };
    await catalogo.guardarAsignaturas([compartida]);
    expect((await catalogo.leer()).asignaturas.find((a) => a.codigo === 'DCSP-00210')).toEqual(compartida);
    // Guardarla de nuevo deja sus carreras exactamente como vienen.
    await catalogo.guardarAsignaturas([{ ...compartida, carreras: [{ carrera: 'KIN', semestre: 5 }] }]);
    expect((await catalogo.leer()).asignaturas.find((a) => a.codigo === 'DCSP-00210')?.carreras).toEqual([
      { carrera: 'KIN', semestre: 5 },
    ]);
    // Al borrarla, sus carreras se van con ella.
    await catalogo.eliminarAsignatura('DCSP-00210');
    const quedan = await pool().query("SELECT 1 FROM asignatura_carreras WHERE asignatura = 'DCSP-00210'");
    expect(quedan.rowCount).toBe(0);
  });

  it('la BD impide borrar un coordinador/a que todavía tiene asignaturas', async () => {
    await borrarTablas();
    const catalogo = new PostgresCatalogoRepositorio(pool(), semilla);
    const { coordinadores } = await catalogo.leer();
    await expect(catalogo.eliminarCoordinador(coordinadores[0].id)).rejects.toThrow();
  });

  it('migra la v1 (coordinador/a en JSON, identificada por NRC) conservando lo editado', async () => {
    await borrarTablas();
    await pool().query(`
      CREATE TABLE asignaturas (nrc text PRIMARY KEY, carrera text NOT NULL, datos text NOT NULL);
      CREATE INDEX asignaturas_carrera_idx ON asignaturas (carrera);
    `);
    const editadas = [
      { nrc: '42301', nombre: 'Fundamentos de Enfermería', carrera: 'ENF', coordinador: 'Daniela Vargas', coordinadorEmail: 'nuevo.correo@ucn.cl' },
      { nrc: '42302', nombre: 'Enfermería Médico-Quirúrgica', carrera: 'ENF', coordinador: 'Daniela Vargas', coordinadorEmail: 'NUEVO.correo@ucn.cl' }, // mismo correo con otras mayúsculas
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
    expect(datos.asignaturas.map((a) => a.codigo).sort()).toEqual(['42301', '42302', '45001']);
    expect(datos.asignaturas.find((a) => a.codigo === '45001')?.carreras).toEqual([
      { carrera: 'KIN', semestre: null },
    ]);
    expect(datos.coordinadores.map((c) => c.correo).sort()).toEqual(['nuevo.correo@ucn.cl', 'projas@ucn.cl']);
    expect(await columnas('asignaturas')).toEqual(['codigo', 'nombre', 'coordinador_id']);
  });

  it('migra la v2 y la v3 (una carrera por asignatura) a asignatura_carreras, sin tocar los datos', async () => {
    await borrarTablas();
    // v2: identificada por `nrc`, con su carrera en la misma tabla y coordinador/a obligatorio.
    await pool().query(`
      CREATE TABLE carreras (codigo text PRIMARY KEY, nombre text NOT NULL);
      CREATE TABLE coordinadores (id text PRIMARY KEY, nombre text NOT NULL, correo text NOT NULL UNIQUE);
      CREATE TABLE asignaturas (
        nrc text PRIMARY KEY, nombre text NOT NULL,
        carrera text NOT NULL REFERENCES carreras (codigo),
        coordinador_id text NOT NULL REFERENCES coordinadores (id)
      );
      CREATE INDEX asignaturas_carrera_idx ON asignaturas (carrera);
      INSERT INTO carreras VALUES ('ENF', 'Enfermería (nombre editado)');
      INSERT INTO coordinadores VALUES ('c1', 'Daniela Vargas', 'dvargas@ucn.cl');
      INSERT INTO asignaturas VALUES ('42301', 'Fundamentos de Enfermería', 'ENF', 'c1');
    `);

    const datos = await new PostgresCatalogoRepositorio(pool(), semilla).leer();
    expect(datos.asignaturas).toEqual([
      {
        codigo: '42301',
        nombre: 'Fundamentos de Enfermería',
        coordinadorId: 'c1',
        carreras: [{ carrera: 'ENF', semestre: null }],
      },
    ]);
    // No se volvió a sembrar; la carrera conserva su nombre y recibe su código de Banner.
    expect(datos.carreras).toEqual([
      { codigo: 'ENF', nombre: 'Enfermería (nombre editado)', codigoBanner: '8516' },
    ]);
    expect(await columnas('asignaturas')).toEqual(['codigo', 'nombre', 'coordinador_id']);
    expect(await columnas('asignatura_carreras')).toEqual(['asignatura', 'carrera', 'semestre']);
  });
});
