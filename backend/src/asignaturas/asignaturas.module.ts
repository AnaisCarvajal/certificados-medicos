import { Module } from '@nestjs/common';
import { obtenerPool } from '../comun/postgres';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import {
  AdminAsignaturasController,
  AsignaturasController,
} from './asignaturas.controller';
import { AsignaturasService } from './asignaturas.service';
import {
  ApiFuenteAsignaturas,
  ArchivoCatalogoAsignaturas,
  FuenteAsignaturas,
  MemoriaCatalogoAsignaturas,
  PostgresCatalogoAsignaturas,
  leerCatalogo,
} from './fuente-asignaturas';

@Module({
  controllers: [AsignaturasController, AdminAsignaturasController],
  providers: [
    AsignaturasService,
    {
      provide: FuenteAsignaturas,
      inject: [CONFIGURACION],
      useFactory: ({ asignaturas, db }: Configuracion): FuenteAsignaturas => {
        if (asignaturas.fuente === 'api') {
          if (!asignaturas.apiUrl) {
            throw new Error(
              'ASIGNATURAS_FUENTE=api requiere ASIGNATURAS_API_URL',
            );
          }
          return new ApiFuenteAsignaturas(
            asignaturas.apiUrl,
            asignaturas.apiToken,
          );
        }
        // Mismo lugar que las justificaciones (ver justificaciones.module.ts).
        const semilla = () => leerCatalogo(asignaturas.archivo);
        switch (db.driver) {
          case 'postgres':
            return new PostgresCatalogoAsignaturas(
              obtenerPool(db.url!, db.ssl),
              semilla,
            );
          case 'memoria':
            return new MemoriaCatalogoAsignaturas(semilla);
          default:
            return new ArchivoCatalogoAsignaturas(asignaturas.archivoBd, semilla);
        }
      },
    },
  ],
  exports: [AsignaturasService],
})
export class AsignaturasModule {}
