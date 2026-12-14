import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';

/**
 * Rutas de administración: header `x-admin-token` con el token de sesión que entrega el inicio de sesión
 * (`POST /api/admin/sesion`), o con ADMIN_TOKEN si está configurado (solo para automatizaciones).
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const token = contexto.switchToHttp().getRequest<Request>().header('x-admin-token') ?? '';
    if (token && (this.auth.esTokenDeServicio(token) || (await this.auth.sesion(token)))) {
      return true;
    }
    throw new ForbiddenException('Sesión inválida o vencida. Vuelve a iniciar sesión.');
  }
}
