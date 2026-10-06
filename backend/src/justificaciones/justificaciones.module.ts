import { Module } from '@nestjs/common';
import { AsignaturasModule } from '../asignaturas/asignaturas.module';
import { obtenerPool } from '../comun/postgres';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import { VerificacionModule } from '../verificacion/verificacion.module';
import {
  AlmacenDocumentos,
  CarpetaLocalAlmacenDocumentos,
} from './almacen-documentos';
import {
  AdminJustificacionesController,
  AdminPanelController,
  JustificacionesController,
} from './justificaciones.controller';
import {
  ArchivoJsonJustificacionesRepositorio,
  JustificacionesRepositorio,
  MemoriaJustificacionesRepositorio,
} from './justificaciones.repositorio';
import { JustificacionesService } from './justificaciones.service';
import {
  PostgresAlmacenDocumentos,
  PostgresJustificacionesRepositorio,
} from './postgres.repositorio';

/**
 * Aquí se "enchufa" la BD: el resto del código solo conoce las clases abstractas
 * `JustificacionesRepositorio` y `AlmacenDocumentos`. Para la BD de la universidad,
 * se agrega otra clase y otro caso en estas fábricas.
 */

@Module({
  imports: [AsignaturasModule, VerificacionModule],
  controllers: [
    JustificacionesController,
    AdminJustificacionesController,
    AdminPanelController,
  ],
  providers: [
    JustificacionesService,
    {
      provide: JustificacionesRepositorio,
      inject: [CONFIGURACION],
      useFactory: ({ db }: Configuracion): JustificacionesRepositorio => {
        switch (db.driver) {
          case 'postgres':
            return new PostgresJustificacionesRepositorio(
              obtenerPool(db.url!, db.ssl),
            );
          case 'memoria':
            return new MemoriaJustificacionesRepositorio();
          default:
            return new ArchivoJsonJustificacionesRepositorio(db.archivo);
        }
      },
    },
    {
      provide: AlmacenDocumentos,
      inject: [CONFIGURACION],
      useFactory: ({ documentos, db }: Configuracion): AlmacenDocumentos =>
        documentos.driver === 'postgres' && db.url
          ? new PostgresAlmacenDocumentos(obtenerPool(db.url, db.ssl))
          : new CarpetaLocalAlmacenDocumentos(documentos.directorio),
    },
  ],
  exports: [JustificacionesRepositorio, JustificacionesService],
})
export class JustificacionesModule {}
