import { Controller, Get } from '@nestjs/common';
import { JustificacionesRepositorio } from '../justificaciones/justificaciones.repositorio';

/**
 * GET /api/salud → { estado: 'ok' }. Lo usa el servidor (Render, Docker) para saber si la app está viva.
 * Consulta la BD para que un "ok" signifique que también hay conexión a la base de datos.
 */
@Controller('salud')
export class SaludController {
  constructor(private readonly repositorio: JustificacionesRepositorio) {}

  @Get()
  async salud(): Promise<{ estado: 'ok' }> {
    await this.repositorio.buscarPorId('salud');
    return { estado: 'ok' };
  }
}
