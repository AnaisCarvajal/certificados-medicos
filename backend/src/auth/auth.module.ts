import { Body, Controller, Get, Global, HttpCode, Module, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AdminGuard } from '../comun/admin.guard';
import { ZodValidationPipe } from '../comun/zod-validation.pipe';
import { CONFIGURACION } from '../config/configuracion';
import {
  type CambioClave,
  CambioClaveSchema,
  type InicioSesion,
  InicioSesionSchema,
  type SesionAdmin,
} from '../contrato';
import { AdministradorRepositorio, crearAdministradorRepositorio } from './administrador.repositorio';
import { AuthService } from './auth.service';

@Controller('admin/sesion')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** POST /api/admin/sesion  { usuario, clave } → { token, usuario, expira }. 401 si no calzan; 429 si hay bloqueo. */
  @Post()
  @HttpCode(200)
  iniciar(
    @Body(new ZodValidationPipe(InicioSesionSchema)) datos: InicioSesion,
    @Req() peticion: Request,
  ): Promise<SesionAdmin> {
    return this.auth.iniciarSesion(datos.usuario, datos.clave, peticion.ip ?? 'desconocida');
  }

  /** GET /api/admin/sesion → ¿sigue vigente? (con el token en `x-admin-token`). */
  @Get()
  @UseGuards(AdminGuard)
  async vigente(@Req() peticion: Request): Promise<{ usuario: string | null }> {
    const sesion = await this.auth.sesion(peticion.header('x-admin-token') ?? '');
    return { usuario: sesion?.usuario ?? null };
  }

  /**
   * PUT /api/admin/sesion/clave  { claveActual, claveNueva } → nueva sesión.
   * Cierra todas las demás sesiones abiertas (p. ej. la de alguien que ya no debe entrar).
   */
  @Put('clave')
  @UseGuards(AdminGuard)
  cambiarClave(
    @Body(new ZodValidationPipe(CambioClaveSchema)) datos: CambioClave,
    @Req() peticion: Request,
  ): Promise<SesionAdmin> {
    return this.auth.cambiarClave(datos.claveActual, datos.claveNueva, peticion.ip ?? 'desconocida');
  }
}

/** Global: AdminGuard lo usa en los controladores de todos los módulos. */
@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    // La cuenta del panel, en la misma BD que todo lo demás (según DB_DRIVER).
    { provide: AdministradorRepositorio, inject: [CONFIGURACION], useFactory: crearAdministradorRepositorio },
  ],
  exports: [AuthService],
})
export class AuthModule {}
