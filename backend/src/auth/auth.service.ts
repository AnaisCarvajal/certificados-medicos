import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import { type Administrador, AdministradorRepositorio } from './administrador.repositorio';
import { hashClave, verificarClave } from './clave';
import { type DatosSesion, crearToken, leerToken } from './sesion';

const MAX_INTENTOS = 5;
const BLOQUEO_MS = 15 * 60 * 1000;
/** Hash de una clave cualquiera: con un usuario inexistente igual se hace el cálculo (mismo tiempo de respuesta). */
const HASH_DE_RELLENO =
  'scrypt:32768:8:1:AAAAAAAAAAAAAAAAAAAAAA:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export type SesionIniciada = { token: string } & Omit<DatosSesion, 'version'>;

/**
 * Inicio de sesión del panel (/admin) con la única cuenta, guardada en la BD (tabla `administradores`).
 * La primera vez, con la tabla vacía, la cuenta se crea con ADMIN_USUARIO y ADMIN_CLAVE_HASH; después se usa
 * solo la de la BD, y la contraseña se cambia desde el panel. La contraseña existe solo como hash.
 * Tras MAX_INTENTOS fallidos seguidos desde la misma IP, se bloquea por 15 minutos.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly secreto: string;
  private readonly fallidos = new Map<string, { intentos: number; hasta: number }>();
  private cuenta?: Promise<Administrador | null>;

  constructor(
    @Inject(CONFIGURACION) private readonly config: Configuracion,
    private readonly repositorio: AdministradorRepositorio,
  ) {
    this.secreto = config.admin.sesionSecreto ?? randomBytes(32).toString('base64url');
    if (!config.admin.sesionSecreto) {
      this.logger.warn('Falta SESION_SECRETO: las sesiones del panel se cierran cada vez que se reinicia el backend');
    }
  }

  async iniciarSesion(usuario: string, clave: string, ip: string): Promise<SesionIniciada> {
    const cuenta = await this.administrador();
    if (!cuenta) {
      throw new ServiceUnavailableException(
        'El acceso al panel no está configurado (falta ADMIN_CLAVE_HASH para crear la cuenta).',
      );
    }
    this.comprobarBloqueo(ip);
    const usuarioCorrecto = iguales(usuario.trim().toLowerCase(), cuenta.usuario.toLowerCase());
    // Siempre se verifica una contraseña (aunque el usuario no exista), para no delatarlo por el tiempo de respuesta.
    const claveCorrecta = await verificarClave(clave, usuarioCorrecto ? cuenta.claveHash : HASH_DE_RELLENO);
    if (!usuarioCorrecto || !claveCorrecta) {
      this.registrarFallo(ip);
      throw new UnauthorizedException('Usuario o contraseña incorrectos');
    }
    this.fallidos.delete(ip);
    this.logger.log(`Inicio de sesión en el panel: ${cuenta.usuario}`);
    return this.nuevaSesion(cuenta);
  }

  /**
   * Cambia la contraseña (pide la actual). Todas las sesiones abiertas dejan de valer, también en otros
   * equipos (p. ej. la de quien ya no debe entrar); quien la cambia sigue conectado con la sesión que se devuelve.
   */
  async cambiarClave(claveActual: string, claveNueva: string, ip: string): Promise<SesionIniciada> {
    const cuenta = await this.administrador();
    if (!cuenta) {
      throw new ServiceUnavailableException('El acceso al panel no está configurado.');
    }
    this.comprobarBloqueo(ip);
    if (!(await verificarClave(claveActual, cuenta.claveHash))) {
      this.registrarFallo(ip);
      throw new BadRequestException({
        message: 'Revisa los datos',
        errores: { claveActual: 'La contraseña actual no es correcta' },
      });
    }
    this.fallidos.delete(ip);
    const actualizada: Administrador = {
      ...cuenta,
      claveHash: await hashClave(claveNueva),
      actualizadaEn: new Date().toISOString(),
    };
    await this.repositorio.guardar(actualizada);
    this.cuenta = Promise.resolve(actualizada);
    this.logger.log(`Contraseña del panel cambiada (${cuenta.usuario}); se cerraron las demás sesiones`);
    return this.nuevaSesion(actualizada);
  }

  /** La sesión del token, si es auténtica, no venció y corresponde a la contraseña vigente; si no, null. */
  async sesion(token: string): Promise<DatosSesion | null> {
    const datos = leerToken(token, this.secreto);
    if (!datos) {
      return null;
    }
    const cuenta = await this.administrador();
    return cuenta && datos.usuario === cuenta.usuario && datos.version === version(cuenta) ? datos : null;
  }

  /** ADMIN_TOKEN fijo (opcional): para automatizaciones como un cron externo, no para personas. */
  esTokenDeServicio(token: string): boolean {
    return !!this.config.adminToken && iguales(token, this.config.adminToken);
  }

  /** La cuenta de la BD. Si no hay ninguna, se crea una sola vez con ADMIN_USUARIO y ADMIN_CLAVE_HASH. */
  private administrador(): Promise<Administrador | null> {
    this.cuenta ??= (async () => {
      const guardada = await this.repositorio.obtener();
      const { usuario, claveHash } = this.config.admin;
      if (guardada || !claveHash) {
        return guardada;
      }
      const inicial = { usuario, claveHash, actualizadaEn: new Date().toISOString() };
      await this.repositorio.guardar(inicial);
      this.logger.log(`Cuenta del panel creada en la BD: ${usuario} (desde ADMIN_CLAVE_HASH)`);
      return inicial;
    })().catch((error: unknown) => {
      this.cuenta = undefined; // se reintenta (p. ej. si la BD estaba caída)
      throw error;
    });
    return this.cuenta;
  }

  private nuevaSesion(cuenta: Administrador): SesionIniciada {
    const datos: DatosSesion = {
      usuario: cuenta.usuario,
      expira: Date.now() + this.config.admin.sesionHoras * 3_600_000,
      version: version(cuenta),
    };
    return { token: crearToken(datos, this.secreto), usuario: datos.usuario, expira: datos.expira };
  }

  private comprobarBloqueo(ip: string): void {
    const registro = this.fallidos.get(ip);
    if (registro && registro.intentos >= MAX_INTENTOS && registro.hasta > Date.now()) {
      const minutos = Math.ceil((registro.hasta - Date.now()) / 60_000);
      throw new HttpException(
        `Demasiados intentos fallidos. Espera ${minutos} minuto(s) e inténtalo de nuevo.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private registrarFallo(ip: string): void {
    const anterior = this.fallidos.get(ip);
    const intentos = (anterior && anterior.hasta > Date.now() ? anterior.intentos : 0) + 1;
    this.fallidos.set(ip, { intentos, hasta: Date.now() + BLOQUEO_MS });
    this.logger.warn(`Contraseña incorrecta (${intentos}/${MAX_INTENTOS}) desde ${ip}`);
  }
}

/** Identifica la contraseña vigente sin revelarla: cambia cuando cambia la contraseña. */
function version(cuenta: Administrador): string {
  return createHash('sha256').update(cuenta.claveHash).digest('base64url').slice(0, 16);
}

function iguales(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
