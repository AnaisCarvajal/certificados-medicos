import { Module } from '@nestjs/common';
import { AsignaturasModule } from './asignaturas/asignaturas.module';
import { SaludController } from './comun/salud.controller';
import { ConfigModule } from './config/config.module';
import { JustificacionesModule } from './justificaciones/justificaciones.module';
import { NotificacionesModule } from './notificaciones/notificaciones.module';

@Module({
  imports: [
    ConfigModule,
    AsignaturasModule,
    JustificacionesModule,
    NotificacionesModule,
  ],
  controllers: [SaludController],
})
export class AppModule {}
