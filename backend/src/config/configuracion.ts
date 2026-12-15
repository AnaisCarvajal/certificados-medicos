/**
 * Toda la configuración sale de variables de entorno (ver `.env.example`).
 * Para desplegar o cambiar una pieza (BD, API de asignaturas, correo) basta con cambiar el .env,
 * sin tocar código.
 */
import { PLAZO_ENVIO_DIAS } from '../contrato';
export interface Configuracion {
  puerto: number;
  /** Orígenes permitidos para CORS, separados por coma. */
  corsOrigenes: string[];
  /** Token fijo opcional para /api/admin (automatizaciones, p. ej. un cron externo). Las personas inician sesión. */
  adminToken?: string;
  /** Inicio de sesión del panel (/admin). */
  admin: {
    usuario: string;
    /** Hash scrypt de la contraseña (npm run admin:clave). Sin él, no se puede iniciar sesión. */
    claveHash?: string;
    /** Secreto para firmar las sesiones. Sin él se inventa uno al arrancar (las sesiones no sobreviven reinicios). */
    sesionSecreto?: string;
    sesionHoras: number;
  };
  /**
   * Carpeta con el frontend ya compilado (Angular). Si existe, el backend lo sirve en la misma URL
   * que la API (una sola imagen Docker, sin CORS). En desarrollo se deja vacío y se usa `ng serve`.
   */
  frontendDir?: string;
  db: {
    /** "json" (archivo local, por defecto) | "postgres" (DATABASE_URL) | "memoria" (tests). */
    driver: 'json' | 'memoria' | 'postgres';
    archivo: string;
    /** postgres://usuario:clave@host:5432/base */
    url?: string;
    /** true para bases administradas a las que se conecta desde fuera de su red. */
    ssl: boolean;
  };
  /** Catálogo (carreras, coordinadores y asignaturas): en la misma BD que las justificaciones. */
  asignaturas: {
    /** Lista inicial (versionada) de asignaturas con que se llena el catálogo la primera vez. */
    archivo: string;
    /** Lista inicial (versionada) de carreras. */
    archivoCarreras: string;
    /** Con DB_DRIVER=json: archivo donde se guardan las asignaturas editadas. */
    archivoBd: string;
  };
  /**
   * Banner (a través del proxy Argos de la universidad): de ahí se trae la malla de cada carrera.
   * Sin URL y token, la sincronización queda deshabilitada (el resto de la app funciona igual).
   */
  banner: {
    url?: string;
    token?: string;
    /** Tiempo máximo por consulta (las mallas grandes pueden tardar). */
    timeoutMs: number;
    /** Cuántas versiones de malla (catálogos) se traen, las más recientes: cubren a los estudiantes actuales. */
    catalogos: number;
    /** false: solo asignaturas obligatorias; true: también electivas y formación general. */
    incluirElectivas: boolean;
  };
  documentos: {
    /** "carpeta" (disco local) | "postgres" (tabla `documentos`). Por defecto sigue a DB_DRIVER. */
    driver: 'carpeta' | 'postgres';
    /** Carpeta donde se guardan los PDF que quedan EN_REVISION (driver "carpeta"). */
    directorio: string;
  };
  verificacion: {
    /** Bajo esta confianza de OCR (0–100) el documento se considera ilegible → EN_REVISION. */
    confianzaMinimaOcr: number;
    /** Bajo esta confianza no se rechaza automáticamente: se manda a revisión. */
    confianzaParaRechazar: number;
    /** Máximo de páginas a pasar por OCR. */
    maxPaginasOcr: number;
    /**
     * Todo lo que pasa la verificación automática queda EN_REVISION. Esto decide los casos DUDOSOS:
     * true → también quedan EN_REVISION; false (por defecto) → se rechazan diciéndole al estudiante por qué.
     */
    revisionManual: boolean;
    /**
     * Días después del último día de licencia en que todavía se puede enviar (48 h → 2).
     * `null` desactiva el control (PLAZO_ENVIO_DIAS=no; lo usan los tests con fechas fijas).
     */
    plazoEnvioDias?: number | null;
  };
  notificaciones: {
    habilitadas: boolean;
    /** Expresión cron (por defecto todos los días a las 08:00). */
    cron: string;
    zonaHoraria: string;
  };
  correo: {
    /**
     * Prioridad: BREVO_API_KEY (API HTTP, sirve donde el SMTP está bloqueado, como Render gratis) →
     * SMTP_HOST → si no hay ninguno, los correos se escriben en `data/outbox/` (modo desarrollo).
     */
    brevoApiKey?: string;
    smtpHost?: string;
    smtpPort: number;
    smtpSeguro: boolean;
    smtpUsuario?: string;
    smtpClave?: string;
    remitente: string;
    carpetaSalida: string;
  };
}

export const CONFIGURACION = Symbol('CONFIGURACION');

const texto = (nombre: string): string | undefined => {
  const valor = process.env[nombre]?.trim();
  return valor ? valor : undefined;
};

const numero = (nombre: string, porDefecto: number): number => {
  const valor = Number(texto(nombre));
  return Number.isFinite(valor) && texto(nombre) !== undefined
    ? valor
    : porDefecto;
};

const booleano = (nombre: string, porDefecto: boolean): boolean => {
  const valor = texto(nombre)?.toLowerCase();
  return valor === undefined
    ? porDefecto
    : ['1', 'true', 'si', 'sí', 'yes'].includes(valor);
};

export function cargarConfiguracion(): Configuracion {
  const driverBd = texto('DB_DRIVER');
  const bd: Configuracion['db']['driver'] =
    driverBd === 'memoria' || driverBd === 'postgres' ? driverBd : 'json';
  const url = texto('DATABASE_URL');
  if (bd === 'postgres' && !url) {
    throw new Error('DB_DRIVER=postgres requiere DATABASE_URL');
  }
  return {
    puerto: numero('PORT', 3000),
    corsOrigenes: (texto('CORS_ORIGIN') ?? 'http://localhost:4200')
      .split(',')
      .map((o) => o.trim()),
    adminToken: texto('ADMIN_TOKEN'),
    admin: {
      usuario: texto('ADMIN_USUARIO') ?? 'admin',
      claveHash: texto('ADMIN_CLAVE_HASH'),
      sesionSecreto: texto('SESION_SECRETO'),
      sesionHoras: numero('ADMIN_SESION_HORAS', 8),
    },
    frontendDir: texto('FRONTEND_DIR'),
    db: {
      driver: bd,
      archivo: texto('DB_FILE') ?? 'data/db.json',
      url,
      ssl: booleano('DATABASE_SSL', false),
    },
    asignaturas: {
      archivo: texto('ASIGNATURAS_FILE') ?? 'data/asignaturas.json',
      archivoCarreras: texto('CARRERAS_FILE') ?? 'data/carreras.json',
      archivoBd: texto('ASIGNATURAS_BD_FILE') ?? 'data/asignaturas.db.json',
    },
    banner: {
      url: texto('ARGOS_PROXY_URL'),
      token: texto('ARGOS_PROXY_TOKEN'),
      timeoutMs: numero('ARGOS_TIMEOUT_MS', 120_000),
      catalogos: numero('BANNER_CATALOGOS', 2),
      incluirElectivas: booleano('BANNER_INCLUIR_ELECTIVAS', false),
    },
    documentos: {
      driver:
        (texto('DOCUMENTOS_DRIVER') ??
          (bd === 'postgres' ? 'postgres' : 'carpeta')) === 'postgres'
          ? 'postgres'
          : 'carpeta',
      directorio: texto('DOCUMENTOS_DIR') ?? 'storage/certificados',
    },
    verificacion: {
      confianzaMinimaOcr: numero('OCR_CONFIANZA_MINIMA', 50),
      confianzaParaRechazar: numero('OCR_CONFIANZA_RECHAZO', 75),
      maxPaginasOcr: numero('OCR_MAX_PAGINAS', 3),
      revisionManual: booleano('REVISION_MANUAL', false),
      plazoEnvioDias:
        texto('PLAZO_ENVIO_DIAS')?.toLowerCase() === 'no'
          ? null
          : numero('PLAZO_ENVIO_DIAS', PLAZO_ENVIO_DIAS),
    },
    notificaciones: {
      habilitadas: booleano('NOTIFICACIONES_HABILITADAS', true),
      cron: texto('NOTIFICACIONES_CRON') ?? '0 8 * * *',
      zonaHoraria: texto('NOTIFICACIONES_TZ') ?? 'America/Santiago',
    },
    correo: {
      brevoApiKey: texto('BREVO_API_KEY'),
      smtpHost: texto('SMTP_HOST'),
      smtpPort: numero('SMTP_PORT', 587),
      smtpSeguro: booleano('SMTP_SECURE', false),
      smtpUsuario: texto('SMTP_USER'),
      smtpClave: texto('SMTP_PASS'),
      remitente:
        texto('MAIL_FROM') ?? 'Justificaciones EIC <no-responder@localhost>',
      carpetaSalida: texto('MAIL_OUTBOX_DIR') ?? 'data/outbox',
    },
  };
}
