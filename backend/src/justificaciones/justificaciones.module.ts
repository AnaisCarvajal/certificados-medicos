import { Module } from '@nestjs/common';
import { AsignaturasModule } from '../asignaturas/asignaturas.module';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import { VerificacionModule } from '../verificacion/verificacion.module';
import {
  AlmacenDocumentos,
  CarpetaLocalAlmacenDocumentos,
} from './almacen-documentos';
import {
  AdminJustificacionesController,
  JustificacionesController,
} from './justificaciones.controller';
import {
  ArchivoJsonJustificacionesRepositorio,
  JustificacionesRepositorio,
  MemoriaJustificacionesRepositorio,
} from './justificaciones.repositorio';
import { JustificacionesService } from './justificaciones.service';

@Module({
  imports: [AsignaturasModule, VerificacionModule],
  controllers: [JustificacionesController, AdminJustificacionesController],
  providers: [
    JustificacionesService,
    {
      provide: JustificacionesRepositorio,
      inject: [CONFIGURACION],
      useFactory: ({ db }: Configuracion): JustificacionesRepositorio =>
        db.driver === 'memoria'
          ? new MemoriaJustificacionesRepositorio()
          : new ArchivoJsonJustificacionesRepositorio(db.archivo),
    },
    {
      provide: AlmacenDocumentos,
      inject: [CONFIGURACION],
      useFactory: ({ documentos }: Configuracion) =>
        new CarpetaLocalAlmacenDocumentos(documentos.directorio),
    },
  ],
  exports: [JustificacionesRepositorio, JustificacionesService],
})
export class JustificacionesModule {}
