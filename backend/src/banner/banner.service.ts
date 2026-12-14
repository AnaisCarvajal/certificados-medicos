import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { CatalogoRepositorio, type AsignaturaRegistro } from '../asignaturas/catalogo.repositorio';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import { CODIGO_ASIGNATURA_REGEX, type ResumenSincronizacion } from '../contrato';
import { ArgosCliente, texto } from './argos.cliente';

/** Consultas de Argos que se usan (mismas del ETL de FAEDUC). */
const CATALOGOS = { id: 110, sql: 'ddlCatalogo' };
const MALLA = { id: 110, sql: 'Mallas' };

interface Importada {
  nombre: string;
  /** carrera → semestre (de la malla más reciente donde aparece). */
  carreras: Map<string, number | null>;
}

const valor = (fila: Record<string, unknown>, campo: string) => {
  const v = fila[campo];
  return v === null || v === undefined ? '' : String(v).trim();
};

/**
 * Trae de Banner la malla de cada carrera que tenga `codigoBanner` y la deja en el catálogo:
 *  - Solo las versiones de malla más recientes (BANNER_CATALOGOS, por defecto 2: cubren a los estudiantes actuales).
 *  - Solo asignaturas obligatorias, salvo BANNER_INCLUIR_ELECTIVAS=true.
 *  - No toca los coordinadores/as asignados ni los nombres editados en el panel.
 *  - Banner manda para esas carreras: lo que ya no está en su malla se quita de la carrera (y se borra si no
 *    queda en ninguna). Solo si la carrera se leyó completa: un error de Banner nunca borra nada.
 */
@Injectable()
export class BannerService {
  private readonly logger = new Logger(BannerService.name);
  private enCurso = false;

  constructor(
    @Inject(CONFIGURACION) private readonly config: Pick<Configuracion, 'banner'>,
    private readonly argos: ArgosCliente,
    private readonly repositorio: CatalogoRepositorio,
  ) {}

  get configurado(): boolean {
    return this.argos.configurado;
  }

  async sincronizar(): Promise<ResumenSincronizacion> {
    if (!this.argos.configurado) {
      throw new ConflictException({
        message:
          'Banner no está configurado: faltan ARGOS_PROXY_URL y ARGOS_PROXY_TOKEN en el backend.',
      });
    }
    if (this.enCurso) {
      throw new ConflictException({ message: 'Ya hay una sincronización con Banner en curso.' });
    }
    this.enCurso = true;
    const inicio = Date.now();
    try {
      return await this.ejecutar();
    } finally {
      this.enCurso = false;
      this.logger.log(`Sincronización con Banner: ${Math.round((Date.now() - inicio) / 1000)} s`);
    }
  }

  private async ejecutar(): Promise<ResumenSincronizacion> {
    const datos = await this.repositorio.leer();
    const carreras = datos.carreras.filter((c) => c.codigoBanner);
    if (!carreras.length) {
      throw new ConflictException({
        message: 'Ninguna carrera tiene código de Banner (columna codigo_banner de la tabla carreras).',
      });
    }

    const importadas = new Map<string, Importada>();
    const leidas = new Set<string>();
    const resumen: ResumenSincronizacion['carreras'] = [];
    for (const carrera of carreras) {
      const fila = {
        codigo: carrera.codigo,
        nombre: carrera.nombre,
        codigoBanner: carrera.codigoBanner!,
        catalogos: [] as string[],
        asignaturas: 0,
      };
      try {
        fila.catalogos = await this.catalogosRecientes(carrera.codigoBanner!);
        const deLaCarrera = new Set<string>();
        // De la más reciente a la más antigua: el nombre y el semestre de la malla nueva mandan.
        for (const catalogo of fila.catalogos) {
          for (const a of await this.malla(carrera.codigoBanner!, catalogo)) {
            const importada = importadas.get(a.codigo) ?? { nombre: a.nombre, carreras: new Map() };
            if (!importada.carreras.has(carrera.codigo)) {
              importada.carreras.set(carrera.codigo, a.semestre);
            }
            importadas.set(a.codigo, importada);
            deLaCarrera.add(a.codigo);
          }
        }
        if (!deLaCarrera.size) {
          throw new Error('Banner no devolvió asignaturas para esta carrera');
        }
        fila.asignaturas = deLaCarrera.size;
        leidas.add(carrera.codigo);
        resumen.push(fila);
      } catch (error) {
        const mensaje = error instanceof Error ? error.message : String(error);
        this.logger.error(`Banner, carrera ${carrera.codigo} (${carrera.codigoBanner}): ${mensaje}`);
        resumen.push({ ...fila, error: mensaje });
      }
    }

    const { guardar, eliminar, nuevas, actualizadas } = this.combinar(
      datos.asignaturas,
      importadas,
      leidas,
    );
    if (guardar.length) {
      await this.repositorio.guardarAsignaturas(guardar);
    }
    for (const codigo of eliminar) {
      await this.repositorio.eliminarAsignatura(codigo);
    }
    const final = await this.repositorio.leer();
    this.logger.log(
      `Banner: ${nuevas} nuevas, ${actualizadas} actualizadas, ${eliminar.length} eliminadas`,
    );
    return {
      carreras: resumen,
      nuevas,
      actualizadas,
      eliminadas: eliminar.length,
      sinCoordinador: final.asignaturas.filter((a) => !a.coordinadorId).length,
    };
  }

  /** Une lo que había con lo que trajo Banner, solo para las carreras que se leyeron completas. */
  private combinar(
    actuales: AsignaturaRegistro[],
    importadas: Map<string, Importada>,
    leidas: Set<string>,
  ) {
    const guardar: AsignaturaRegistro[] = [];
    const eliminar: string[] = [];
    let nuevas = 0;
    let actualizadas = 0;
    const porCodigo = new Map(actuales.map((a) => [a.codigo, a]));

    for (const [codigo, importada] of importadas) {
      const actual = porCodigo.get(codigo);
      const carreras = new Map(actual?.carreras.map((c) => [c.carrera, c.semestre]) ?? []);
      for (const [carrera, semestre] of importada.carreras) {
        carreras.set(carrera, semestre);
      }
      const registro: AsignaturaRegistro = {
        codigo,
        nombre: actual?.nombre ?? importada.nombre,
        coordinadorId: actual?.coordinadorId ?? null,
        carreras: [...carreras].map(([carrera, semestre]) => ({ carrera, semestre })),
      };
      if (!actual) {
        nuevas++;
        guardar.push(registro);
      } else if (distintas(actual, registro)) {
        actualizadas++;
        guardar.push(registro);
      }
    }

    // Lo que ya no está en Banner deja esas carreras; si no queda en ninguna, se borra.
    for (const actual of actuales.filter((a) => !importadas.has(a.codigo))) {
      const quedan = actual.carreras.filter((c) => !leidas.has(c.carrera));
      if (!quedan.length) {
        eliminar.push(actual.codigo);
      } else if (quedan.length < actual.carreras.length) {
        actualizadas++;
        guardar.push({ ...actual, carreras: quedan });
      }
    }
    return { guardar, eliminar, nuevas, actualizadas };
  }

  /** Versiones de malla de la carrera, de la más reciente a la más antigua ("000000" no es una malla real). */
  private async catalogosRecientes(codigoBanner: string): Promise<string[]> {
    const { filas } = await this.argos.consultar(CATALOGOS.id, CATALOGOS.sql, [
      texto('ddlCarrera.CODCARRERA', codigoBanner),
    ]);
    const catalogos = [...new Set(filas.map((f) => valor(f, 'CATALOGO')))]
      .filter((c) => /^\d{6}$/.test(c) && c !== '000000')
      .sort()
      .reverse()
      .slice(0, this.config.banner.catalogos);
    if (!catalogos.length) {
      throw new Error('Banner no devolvió versiones de malla para esta carrera');
    }
    return catalogos;
  }

  private async malla(
    codigoBanner: string,
    catalogo: string,
  ): Promise<{ codigo: string; nombre: string; semestre: number | null }[]> {
    const { filas } = await this.argos.consultar(MALLA.id, MALLA.sql, [
      texto('ddlArea.SMRACAA_AREA', null),
      texto('ddlCarrera.CODCARRERA', codigoBanner),
      texto('ddlCatalogo.CATALOGO', catalogo),
    ]);
    return filas.flatMap((fila) => {
      // TIPO con valor = electiva o formación general (un grupo con varias opciones).
      if (valor(fila, 'TIPO') && !this.config.banner.incluirElectivas) {
        return [];
      }
      const codigo = valor(fila, 'MATERIACURSO').toUpperCase();
      const nombre = valor(fila, 'TITULO').slice(0, 150);
      if (!CODIGO_ASIGNATURA_REGEX.test(codigo) || !nombre) {
        return [];
      }
      // AREA = "8516-S03" → 3.er semestre.
      const semestre = Number(valor(fila, 'AREA').match(/-S(\d{1,2})$/i)?.[1]) || null;
      return [{ codigo, nombre, semestre }];
    });
  }
}

function distintas(a: AsignaturaRegistro, b: AsignaturaRegistro): boolean {
  const clave = (r: AsignaturaRegistro) =>
    JSON.stringify([
      r.nombre,
      [...r.carreras].sort((x, y) => x.carrera.localeCompare(y.carrera)),
    ]);
  return clave(a) !== clave(b);
}
