import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';

/**
 * Protección mínima para las rutas de revisión: header `x-admin-token` igual a ADMIN_TOKEN.
 * Pensado para uso local; antes de producción conviene reemplazarlo por login institucional.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(CONFIGURACION) private readonly config: Configuracion) {}

  canActivate(contexto: ExecutionContext): boolean {
    const esperado = this.config.adminToken;
    if (!esperado) {
      throw new ForbiddenException(
        'Las rutas de administración están deshabilitadas (falta ADMIN_TOKEN)',
      );
    }
    const recibido =
      contexto.switchToHttp().getRequest<Request>().header('x-admin-token') ??
      '';
    const a = Buffer.from(recibido);
    const b = Buffer.from(esperado);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new ForbiddenException('Token de administración inválido');
    }
    return true;
  }
}
