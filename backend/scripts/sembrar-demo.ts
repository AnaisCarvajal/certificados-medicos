/**
 * Carga justificaciones de DEMOSTRACIÓN para ver cómo se ve el panel con muchos datos (por defecto 50).
 *
 *   cd backend
 *   npm run sembrar:demo            → 50
 *   npm run sembrar:demo -- 120     → 120
 *
 * Usa la misma BD que tu backend local (backend/.env): PostgreSQL (p. ej. el del docker compose, con
 * .env.docker.example) o el archivo data/db.json. Cada registro se valida con el contrato, igual que en la app.
 * Mezcla estados: en revisión (con un PDF de ejemplo para "Ver certificado"), aprobadas (avisadas o no) y
 * rechazadas con su motivo. Para quitarlas: /admin → "Borrar todas las justificaciones".
 *
 * Por seguridad se niega a escribir en una BD que no sea local (p. ej. la de Render), salvo con --forzar.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { AsignaturasService } from '../src/asignaturas/asignaturas.service';
import { crearCatalogoRepositorio } from '../src/asignaturas/catalogo.repositorio';
import { cerrarPools, obtenerPool } from '../src/comun/postgres';
import { cargarConfiguracion } from '../src/config/configuracion';
import {
  type AsignaturaCatalogo,
  type Estado,
  type RegistroJustificacion,
  RegistroJustificacionSchema,
  TEXTOS_ACEPTACION,
  calcularDigitoVerificador,
  sumarDias,
} from '../src/contrato';
import {
  type AlmacenDocumentos,
  CarpetaLocalAlmacenDocumentos,
} from '../src/justificaciones/almacen-documentos';
import {
  ArchivoJsonJustificacionesRepositorio,
  type JustificacionesRepositorio,
} from '../src/justificaciones/justificaciones.repositorio';
import {
  PostgresAlmacenDocumentos,
  PostgresJustificacionesRepositorio,
} from '../src/justificaciones/postgres.repositorio';
import { MENSAJE_REVISION } from '../src/verificacion/verificador';
import { crearPdfTexto } from '../test/pdf-de-prueba';

const HOSTS_LOCALES = ['localhost', '127.0.0.1', '::1', 'bd', 'host.docker.internal'];

const NOMBRES = ['Valentina', 'Martín', 'Josefa', 'Benjamín', 'Catalina', 'Tomás', 'Antonia', 'Matías', 'Isidora', 'Vicente', 'Florencia', 'Joaquín', 'Constanza', 'Agustín', 'Fernanda', 'Diego', 'Camila', 'Lucas', 'Javiera', 'Sebastián'];
const APELLIDOS = ['González', 'Muñoz', 'Rojas', 'Díaz', 'Pérez', 'Soto', 'Contreras', 'Silva', 'Martínez', 'Sepúlveda', 'Morales', 'Rodríguez', 'López', 'Fuentes', 'Hernández', 'Torres', 'Araya', 'Flores', 'Espinoza', 'Valenzuela'];
const PROFESIONALES = ['Dr. Juan Soto Pérez', 'Dra. María Fernández Lagos', 'Dr. Pedro Castillo Rivas', 'Dra. Carla Núñez Ibarra', 'Dr. Andrés Vega Tapia'];
const MOTIVOS_RECHAZO = [
  'El certificado parece editado: el timbre no corresponde al centro médico.',
  'El documento no tiene firma ni timbre del profesional.',
  'Las fechas del certificado fueron modificadas.',
  'El certificado corresponde a otra persona.',
  'Es una captura de pantalla de un texto, no un certificado médico.',
];

/** Números pseudoaleatorios con semilla: cada ejecución genera un set parecido, pero no idéntico. */
let semilla = Date.now() % 2147483647;
const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
const elegir = <T>(lista: readonly T[]): T => lista[Math.floor(azar() * lista.length)];
const entero = (min: number, max: number) => min + Math.floor(azar() * (max - min + 1));
const quitarTildes = (texto: string) => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '');

function hoy(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });
}

function rutAleatorio(): string {
  const cuerpo = String(entero(18_000_000, 22_999_999));
  return `${cuerpo}-${calcularDigitoVerificador(cuerpo)}`;
}

/** 30% en revisión, 50% aprobadas, 20% rechazadas. */
function estadoAleatorio(): Estado {
  const n = azar();
  return n < 0.3 ? 'EN_REVISION' : n < 0.8 ? 'APROBADA' : 'RECHAZADA';
}

async function conectar(): Promise<{
  repositorio: JustificacionesRepositorio;
  almacen: AlmacenDocumentos;
  destino: string;
}> {
  const config = cargarConfiguracion();
  const { db, documentos } = config;
  if (db.driver === 'postgres') {
    const host = new URL(db.url!).hostname;
    if (!HOSTS_LOCALES.includes(host) && !process.argv.includes('--forzar')) {
      throw new Error(
        `DATABASE_URL apunta a "${host}", que no parece una BD local. No se cargan datos de demo ahí ` +
          '(¿es la de Render?). Si de verdad quieres hacerlo, agrega --forzar.',
      );
    }
    const pool = obtenerPool(db.url!, db.ssl);
    return {
      repositorio: new PostgresJustificacionesRepositorio(pool),
      almacen:
        documentos.driver === 'postgres'
          ? new PostgresAlmacenDocumentos(pool)
          : new CarpetaLocalAlmacenDocumentos(documentos.directorio),
      destino: `PostgreSQL en ${host}`,
    };
  }
  if (db.driver === 'json') {
    return {
      repositorio: new ArchivoJsonJustificacionesRepositorio(db.archivo),
      almacen: new CarpetaLocalAlmacenDocumentos(documentos.directorio),
      destino: `el archivo ${db.archivo}`,
    };
  }
  throw new Error('DB_DRIVER=memoria no guarda nada: usa json o postgres.');
}

async function crearRegistro(
  catalogo: AsignaturaCatalogo[],
  almacen: AlmacenDocumentos,
): Promise<RegistroJustificacion> {
  const id = randomUUID();
  const estado = estadoAleatorio();
  // Una carrera que tenga asignaturas en el catálogo (el de la BD: las de Banner, si ya se sincronizó).
  const carrera = elegir([...new Set(catalogo.flatMap((a) => a.carreras.map((c) => c.carrera)))]);
  const deLaCarrera = catalogo.filter((a) => a.carreras.some((c) => c.carrera === carrera));
  const asignaturas = [...deLaCarrera]
    .sort(() => azar() - 0.5)
    .slice(0, Math.min(deLaCarrera.length, entero(1, 3)));

  const nombre = elegir(NOMBRES);
  const apellido1 = elegir(APELLIDOS);
  const apellido2 = elegir(APELLIDOS);
  const nombreCompleto = `${nombre} ${apellido1} ${apellido2}`;
  const correo = `${quitarTildes(nombre)}.${quitarTildes(apellido1)}`.toLowerCase() + '@alumnos.ucn.cl';
  const nombreProfesional = elegir(PROFESIONALES).replace(/^Dra?\. /, '');

  // En revisión: licencias recientes. Resueltas: repartidas en los últimos dos meses.
  const fechaDesde = sumarDias(hoy(), estado === 'EN_REVISION' ? -entero(0, 6) : -entero(3, 60));
  const dias = entero(1, 5);
  const fechaHasta = dias > 1 ? sumarDias(fechaDesde, dias - 1) : undefined;
  const creada = new Date(`${fechaDesde}T${String(entero(8, 22)).padStart(2, '0')}:${String(entero(0, 59)).padStart(2, '0')}:00-03:00`);
  creada.setDate(creada.getDate() + entero(0, 1));
  const creadaEn = creada.toISOString();
  const revisadaEn = new Date(creada.getTime() + entero(1, 48) * 3_600_000).toISOString();

  const pdf = crearPdfTexto([
    'CENTRO MEDICO DE DEMOSTRACION',
    'CERTIFICADO MEDICO',
    `${elegir(PROFESIONALES)} certifica que el paciente`,
    `${quitarTildes(nombreCompleto)}`,
    `requiere reposo desde el ${fechaDesde.split('-').reverse().join('/')} por ${dias} dias.`,
    '',
    '(Documento ficticio generado por sembrar-demo)',
  ]);
  const yaEmpezo = fechaDesde <= hoy();
  const motivoRechazo = elegir(MOTIVOS_RECHAZO);

  const registro: RegistroJustificacion = {
    id,
    creadaEn,
    actualizadaEn: estado === 'EN_REVISION' ? creadaEn : revisadaEn,
    estado,
    motivo: 'CERTIFICADO_MEDICO',
    alumno: { nombreCompleto, rut: rutAleatorio(), correo },
    carrera,
    asignaturas: asignaturas.map((a) => ({
      codigo: a.codigo,
      nombre: a.nombre,
      coordinador: a.coordinador,
      coordinadorEmail: a.coordinadorEmail,
      // Las aprobadas cuya licencia ya empezó, casi siempre ya fueron avisadas.
      notificacion:
        estado === 'APROBADA' && yaEmpezo && azar() < 0.85
          ? { enviada: true, enviadaEn: revisadaEn }
          : { enviada: false },
    })),
    fechaDesde,
    fechaHasta,
    nombreProfesional,
    verificacion: {
      metodo: azar() < 0.6 ? 'texto' : 'ocr',
      confianza: entero(70, 100),
      legible: true,
      criterios: {
        nombreAlumno: true,
        rutAlumno: azar() < 0.5,
        profesional: true,
        fechas: true,
        documentoMedico: true,
      },
      fechasEncontradas: [fechaDesde],
    },
    documento: {
      sha256: createHash('sha256').update(pdf).digest('hex'),
      bytes: pdf.byteLength,
      // Como en la app: el PDF solo existe mientras está en revisión.
      archivo: estado === 'EN_REVISION' ? await almacen.guardar(id, pdf) : undefined,
    },
    observaciones:
      estado === 'EN_REVISION' ? [MENSAJE_REVISION] : estado === 'RECHAZADA' ? [motivoRechazo] : [],
    // Sin alertas: con REVISION_MANUAL=false (como en Render) los casos dudosos se rechazan al enviarse,
    // así que lo que llega a revisión nunca las trae.
    notasInternas: [],
    aceptaciones: {
      version: TEXTOS_ACEPTACION.version,
      declaracionVeraz: true,
      consentimientoDatos: true,
      aceptadasEn: creadaEn,
    },
    revision:
      estado === 'EN_REVISION'
        ? undefined
        : {
            revisadaEn,
            decision: estado,
            comentario: estado === 'RECHAZADA' ? motivoRechazo : undefined,
          },
  };
  // Misma validación que al leer de la BD: si el contrato cambia, el script avisa en vez de guardar basura.
  return RegistroJustificacionSchema.parse(registro);
}

async function main(): Promise<void> {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  const cantidad = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 50);
  const { repositorio, almacen, destino } = await conectar();
  const catalogo = await new AsignaturasService(
    crearCatalogoRepositorio(cargarConfiguracion()),
  ).listarCatalogo();
  if (!catalogo.length) {
    throw new Error('El catálogo no tiene asignaturas: sincroniza con Banner primero (npm run banner:sincronizar).');
  }

  const conteo: Record<Estado, number> = { EN_REVISION: 0, APROBADA: 0, RECHAZADA: 0 };
  for (let i = 0; i < cantidad; i++) {
    const registro = await crearRegistro(catalogo, almacen);
    await repositorio.guardar(registro);
    conteo[registro.estado]++;
  }
  console.log(
    `Se cargaron ${cantidad} justificaciones de demo en ${destino}: ` +
      `${conteo.EN_REVISION} en revisión, ${conteo.APROBADA} aprobadas, ${conteo.RECHAZADA} rechazadas.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(`No se cargaron los datos de demo: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  })
  .finally(() => cerrarPools());
