import { Controller, Get, HttpCode, Module, Post, UseGuards } from '@nestjs/common';
import { AsignaturasModule } from '../asignaturas/asignaturas.module';
import { AdminGuard } from '../comun/admin.guard';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import type { ResumenSincronizacion } from '../contrato';
import { ArgosCliente } from './argos.cliente';
import { BannerService } from './banner.service';

/** Sincronización del catálogo con Banner, desde el panel. Requiere `x-admin-token`. */
@Controller('admin/banner')
@UseGuards(AdminGuard)
export class BannerController {
  constructor(private readonly banner: BannerService) {}

  /** GET /api/admin/banner → ¿está configurado el acceso a Banner? */
  @Get()
  estado(): { configurado: boolean } {
    return { configurado: this.banner.configurado };
  }

  /** POST /api/admin/banner/sincronizar → trae las mallas (puede tardar un minuto). */
  @Post('sincronizar')
  @HttpCode(200)
  sincronizar(): Promise<ResumenSincronizacion> {
    return this.banner.sincronizar();
  }
}

@Module({
  imports: [AsignaturasModule],
  controllers: [BannerController],
  providers: [
    BannerService,
    {
      provide: ArgosCliente,
      inject: [CONFIGURACION],
      useFactory: ({ banner }: Configuracion) =>
        new ArgosCliente({ url: banner.url, token: banner.token, timeoutMs: banner.timeoutMs }),
    },
  ],
})
export class BannerModule {}
