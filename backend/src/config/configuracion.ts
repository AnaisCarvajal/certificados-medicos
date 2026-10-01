/**
 * Toda la configuración sale de variables de entorno (ver `.env.example`).
 * Para desplegar o cambiar una pieza (BD, API de asignaturas, correo) basta con cambiar el .env,
 * sin tocar código.
 */
export interface Configuracion {
  puerto: number;
  /** Orígenes permitidos para CORS, separados por coma. */
  corsOrigenes: string[];
  /** Token para las rutas /api/admin. Si no está definido, esas rutas quedan deshabilitadas. */
  adminToken?: string;
  db: {
    /** "json" (archivo local, por defecto) | "memoria" (tests). */
    driver: 'json' | 'memoria';
    archivo: string;
  };
  asignaturas: {
    /** "archivo" (JSON local) | "api" (HTTP externo). */
    fuente: 'archivo' | 'api';
    archivo: string;
    apiUrl?: string;
    apiToken?: string;
  };
  documentos: {
    /** Carpeta donde se guardan los PDF que quedan EN_REVISION. */
    directorio: string;
  };
  verificacion: {
    /** Bajo esta confianza de OCR (0–100) el documento se considera ilegible → EN_REVISION. */
    confianzaMinimaOcr: number;
    /** Bajo esta confianza no se rechaza automáticamente: se manda a revisión. */
    confianzaParaRechazar: number;
    /** Máximo de páginas a pasar por OCR. */
    maxPaginasOcr: number;
  };
  notificaciones: {
    habilitadas: boolean;
    /** Expresión cron (por defecto todos los días a las 08:00). */
    cron: string;
    zonaHoraria: string;
  };
  correo: {
    /** Si no hay SMTP_HOST, los correos se escriben en `data/outbox/` y en el log (modo desarrollo). */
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
  return {
    puerto: numero('PORT', 3000),
    corsOrigenes: (texto('CORS_ORIGIN') ?? 'http://localhost:4200')
      .split(',')
      .map((o) => o.trim()),
    adminToken: texto('ADMIN_TOKEN'),
    db: {
      driver: texto('DB_DRIVER') === 'memoria' ? 'memoria' : 'json',
      archivo: texto('DB_FILE') ?? 'data/db.json',
    },
    asignaturas: {
      fuente: texto('ASIGNATURAS_FUENTE') === 'api' ? 'api' : 'archivo',
      archivo: texto('ASIGNATURAS_FILE') ?? 'data/asignaturas.json',
      apiUrl: texto('ASIGNATURAS_API_URL'),
      apiToken: texto('ASIGNATURAS_API_TOKEN'),
    },
    documentos: {
      directorio: texto('DOCUMENTOS_DIR') ?? 'storage/certificados',
    },
    verificacion: {
      confianzaMinimaOcr: numero('OCR_CONFIANZA_MINIMA', 50),
      confianzaParaRechazar: numero('OCR_CONFIANZA_RECHAZO', 75),
      maxPaginasOcr: numero('OCR_MAX_PAGINAS', 3),
    },
    notificaciones: {
      habilitadas: booleano('NOTIFICACIONES_HABILITADAS', true),
      cron: texto('NOTIFICACIONES_CRON') ?? '0 8 * * *',
      zonaHoraria: texto('NOTIFICACIONES_TZ') ?? 'America/Santiago',
    },
    correo: {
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
