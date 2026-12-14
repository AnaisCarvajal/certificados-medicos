import { ConflictException } from '@nestjs/common';
import {
  type AsignaturaRegistro,
  MemoriaCatalogoRepositorio,
} from '../asignaturas/catalogo.repositorio';
import type { Configuracion } from '../config/configuracion';
import { ArgosCliente } from './argos.cliente';
import { BannerService } from './banner.service';

/** Respuesta con la forma real del proxy Argos: { data: { Fields: [{Name}], Records: [[...]] } }. */
function respuesta(filas: Record<string, unknown>[]): Response {
  const campos = [...new Set(filas.flatMap((f) => Object.keys(f)))];
  return new Response(
    JSON.stringify({
      data: { Fields: campos.map((Name) => ({ Name })), Records: filas.map((f) => campos.map((c) => f[c] ?? null)) },
    }),
  );
}

const fila = (carrera: string, semestre: number, codigo: string, titulo: string, tipo: string | null = null) => ({
  CODCARRERA: carrera,
  NOMCARRERA: 'X',
  AREA: `${carrera}-S${String(semestre).padStart(2, '0')}`,
  CICLO: 'Básico',
  TIPO: tipo,
  MATERIACURSO: codigo,
  TITULO: titulo,
  CREDITO: 5,
});

/** Mallas de prueba por carrera y catálogo (lo que devolvería Banner). */
const MALLAS: Record<string, Record<string, Record<string, unknown>[]>> = {
  '8516': {
    '202610': [
      fila('8516', 1, 'DCBI-00111', 'Morfología Integral Enfermería'),
      fila('8516', 3, 'DCSP-00210', 'Salud Pública (nombre 2026)'),
      fila('8516', 1, 'DDOC-00070', 'Lengua de Señas A-I', 'UNFE10001'), // electiva
    ],
    '201810': [
      fila('8516', 2, 'DCSP-00210', 'Salud Pública (nombre 2018)'),
      fila('8516', 7, 'DCCL-07003', 'Mo Nivel Sec y Ter de Atención'),
      fila('8516', 7, 'DCCL-07003', 'Mo Nivel Sec y Ter de Atención'), // repetida en la misma malla
    ],
    '201520': [fila('8516', 1, 'VIEJA-00001', 'De una malla antigua')],
  },
  '8906': {
    '202610': [fila('8906', 4, 'DCSP-00210', 'Salud Pública (Kine)'), fila('8906', 2, 'HAKN-00201', 'Biomecánica')],
    '201810': [],
  },
};

function crear(opciones: { fallaCarrera?: string; configurado?: boolean } = {}) {
  const llamadas: { sql: string; carrera?: string; catalogo?: string }[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const cuerpo = init.body as URLSearchParams;
    const { SQLName } = JSON.parse(cuerpo.get('UniqueId')!).DataBlock as { SQLName: string };
    const variables = JSON.parse(cuerpo.get('JSONData')!).Variables as { Name: string; Value: string }[];
    const v = (nombre: string) => variables.find((x) => x.Name === nombre)?.Value;
    const carrera = v('ddlCarrera.CODCARRERA')!;
    llamadas.push({ sql: SQLName, carrera, catalogo: v('ddlCatalogo.CATALOGO') });
    if (carrera === opciones.fallaCarrera) {
      return new Response('', { status: 500 });
    }
    if (SQLName === 'ddlCatalogo') {
      return respuesta([...Object.keys(MALLAS[carrera]), '000000'].map((CATALOGO) => ({ CATALOGO })));
    }
    return respuesta(MALLAS[carrera][v('ddlCatalogo.CATALOGO')!] ?? []);
  }) as unknown as typeof fetch;

  const config = { banner: { timeoutMs: 1000, catalogos: 2, incluirElectivas: false } } as Configuracion;
  const argos = new ArgosCliente(
    {
      url: opciones.configurado === false ? undefined : 'https://argos.test',
      token: 'token',
      timeoutMs: 1000,
      pausaMs: 0,
      reintentos: 0,
    },
    fetcher,
  );
  // Catálogo ya existente: una asignatura de ejemplo, una con coordinador/a y nombre editado, y una de otra carrera.
  const existentes: AsignaturaRegistro[] = [
    { codigo: 'ENF-301', nombre: 'Ejemplo', coordinadorId: 'c1', carreras: [{ carrera: 'ENF', semestre: null }] },
    {
      codigo: 'DCCL-07003',
      nombre: 'Módulo Nivel Secundario (editado)',
      coordinadorId: 'c1',
      carreras: [{ carrera: 'ENF', semestre: null }],
    },
    { codigo: 'MIX-001', nombre: 'Compartida', coordinadorId: null, carreras: [{ carrera: 'ENF', semestre: 1 }, { carrera: 'OTRA', semestre: 1 }] },
  ];
  const repositorio = new MemoriaCatalogoRepositorio(() =>
    Promise.resolve({
      carreras: [
        { codigo: 'ENF', nombre: 'Enfermería', codigoBanner: '8516' },
        { codigo: 'KIN', nombre: 'Kinesiología', codigoBanner: '8906' },
        { codigo: 'OTRA', nombre: 'Sin Banner' },
      ],
      coordinadores: [{ id: 'c1', nombre: 'Daniela Vargas', correo: 'dvargas@ucn.cl' }],
      asignaturas: existentes,
    }),
  );
  return { servicio: new BannerService(config, argos, repositorio), repositorio, llamadas };
}

const buscar = async (repositorio: MemoriaCatalogoRepositorio, codigo: string) =>
  (await repositorio.leer()).asignaturas.find((a) => a.codigo === codigo);

describe('BannerService.sincronizar', () => {
  it('trae solo las 2 mallas más recientes de cada carrera (no la "000000" ni las antiguas)', async () => {
    const { servicio, llamadas } = crear();
    const resumen = await servicio.sincronizar();
    expect(resumen.carreras.map((c) => [c.codigo, c.catalogos])).toEqual([
      ['ENF', ['202610', '201810']],
      ['KIN', ['202610', '201810']],
    ]);
    expect(llamadas.filter((l) => l.sql === 'Mallas').map((l) => l.catalogo)).not.toContain('201520');
  });

  it('importa las obligatorias con su semestre, sin electivas, y une las compartidas entre carreras', async () => {
    const { servicio, repositorio } = crear();
    await servicio.sincronizar();
    expect(await buscar(repositorio, 'DDOC-00070')).toBeUndefined(); // electiva
    expect(await buscar(repositorio, 'DCBI-00111')).toEqual({
      codigo: 'DCBI-00111',
      nombre: 'Morfología Integral Enfermería',
      coordinadorId: null,
      carreras: [{ carrera: 'ENF', semestre: 1 }],
    });
    // Misma asignatura en dos carreras y dos mallas: nombre y semestre de la malla más nueva.
    const compartida = await buscar(repositorio, 'DCSP-00210');
    expect(compartida?.nombre).toBe('Salud Pública (nombre 2026)');
    expect(compartida?.carreras).toEqual([
      { carrera: 'ENF', semestre: 3 },
      { carrera: 'KIN', semestre: 4 },
    ]);
  });

  it('conserva el coordinador/a y el nombre editado; quita lo que ya no está en Banner', async () => {
    const { servicio, repositorio } = crear();
    const resumen = await servicio.sincronizar();
    expect(await buscar(repositorio, 'DCCL-07003')).toEqual({
      codigo: 'DCCL-07003',
      nombre: 'Módulo Nivel Secundario (editado)',
      coordinadorId: 'c1',
      carreras: [{ carrera: 'ENF', semestre: 7 }],
    });
    expect(await buscar(repositorio, 'ENF-301')).toBeUndefined(); // ejemplo que no está en la malla
    // Sigue en la carrera sin Banner; solo deja Enfermería.
    expect((await buscar(repositorio, 'MIX-001'))?.carreras).toEqual([{ carrera: 'OTRA', semestre: 1 }]);
    // Nuevas: DCBI-00111, DCSP-00210 y HAKN-00201 (DCCL-07003 ya existía).
    expect(resumen).toMatchObject({ nuevas: 3, actualizadas: 2, eliminadas: 1 });
    expect(resumen.sinCoordinador).toBe(4); // las 3 nuevas + la compartida, que ya no tenía
  });

  it('si Banner falla para una carrera, informa el error y no borra nada de esa carrera', async () => {
    const { servicio, repositorio } = crear({ fallaCarrera: '8516' });
    const resumen = await servicio.sincronizar();
    expect(resumen.carreras.find((c) => c.codigo === 'ENF')?.error).toContain('HTTP 500');
    expect(await buscar(repositorio, 'ENF-301')).toBeDefined();
    expect(await buscar(repositorio, 'HAKN-00201')).toBeDefined(); // Kinesiología sí se sincronizó
  });

  it('sin URL o token de Argos, avisa que no está configurado', async () => {
    const { servicio } = crear({ configurado: false });
    expect(servicio.configurado).toBe(false);
    await expect(servicio.sincronizar()).rejects.toBeInstanceOf(ConflictException);
  });
});
