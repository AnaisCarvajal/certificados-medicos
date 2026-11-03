import { Controller, HttpCode, Module, Post, UseGuards } from '@nestjs/common';
import { AsignaturasModule } from '../asignaturas/asignaturas.module';
import { AdminGuard } from '../comun/admin.guard';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import { JustificacionesModule } from '../justificaciones/justificaciones.module';
import { BrevoCartero, Cartero, CarpetaCartero, SmtpCartero } from './correo';
import { NotificacionesService } from './notificaciones.service';

@Controller('admin/notificaciones')
@UseGuards(AdminGuard)
export class NotificacionesController {
  constructor(private readonly notificaciones: NotificacionesService) {}

  /** Envía ahora (sin esperar las 08:00) las notificaciones pendientes. */
  @Post('enviar')
  @HttpCode(200)
  enviar() {
    return this.notificaciones.enviarPendientes();
  }
}

@Module({
  imports: [JustificacionesModule, AsignaturasModule],
  controllers: [NotificacionesController],
  providers: [
    NotificacionesService,
    {
      provide: Cartero,
      inject: [CONFIGURACION],
      useFactory: ({ correo }: Configuracion): Cartero => {
        if (correo.brevoApiKey) {
          return new BrevoCartero(correo.brevoApiKey, correo.remitente);
        }
        return correo.smtpHost
          ? new SmtpCartero(correo)
          : new CarpetaCartero(correo.carpetaSalida);
      },
    },
  ],
})
export class NotificacionesModule {}
