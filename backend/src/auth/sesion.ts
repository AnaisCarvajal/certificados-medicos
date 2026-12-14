import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Token de sesión del panel: `datos.firma`, con los datos en base64url y una firma HMAC-SHA256 con SESION_SECRETO.
 * El servidor no guarda sesiones: si la firma no calza o venció, no vale. `version` identifica la contraseña
 * vigente al iniciar sesión: al cambiarla, todas las sesiones anteriores dejan de valer.
 */
export interface DatosSesion {
  usuario: string;
  /** Vencimiento (ms desde 1970). */
  expira: number;
  version: string;
}

const firmar = (datos: string, secreto: string) =>
  createHmac('sha256', secreto).update(datos).digest('base64url');

export function crearToken(datos: DatosSesion, secreto: string): string {
  const cuerpo = Buffer.from(
    JSON.stringify({ u: datos.usuario, e: datos.expira, v: datos.version }),
  ).toString('base64url');
  return `${cuerpo}.${firmar(cuerpo, secreto)}`;
}

/** Los datos de la sesión si el token es auténtico y no ha vencido; si no, null. */
export function leerToken(token: string, secreto: string, ahora = Date.now()): DatosSesion | null {
  const [cuerpo, firma] = token.split('.');
  if (!cuerpo || !firma) {
    return null;
  }
  const esperada = Buffer.from(firmar(cuerpo, secreto));
  const recibida = Buffer.from(firma);
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) {
    return null;
  }
  try {
    const { u, e, v } = JSON.parse(Buffer.from(cuerpo, 'base64url').toString()) as {
      u?: unknown;
      e?: unknown;
      v?: unknown;
    };
    if (typeof u !== 'string' || typeof e !== 'number' || typeof v !== 'string' || e <= ahora) {
      return null;
    }
    return { usuario: u, expira: e, version: v };
  } catch {
    return null;
  }
}
