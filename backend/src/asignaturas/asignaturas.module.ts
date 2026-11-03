import { Module } from '@nestjs/common';
import { obtenerPool } from '../comun/postgres';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import {
  AdminAsignaturasController,
  AdminCoordinadoresController,
  AsignaturasController,
} from './asignaturas.controller';
import { AsignaturasService } from './asignaturas.service';
import {
  ArchivoCatalogoRepositorio,
  CatalogoRepositorio,
  MemoriaCatalogoRepositorio,
  PostgresCatalogoRepositorio,
  leerCarreras,
  leerCatalogo,
  normalizarCatalogo,
} from './catalogo.repositorio';
import {
  ApiFuenteAsignaturas,
  BdFuenteAsignaturas,
  FuenteAsignaturas,
} from './fuente-asignaturas';

@Module({
  controllers: [AsignaturasController, AdminAsignaturasController, AdminCoordinadoresController],
  providers: [
    AsignaturasService,
    {
      // Carreras, coordinadores y asignaturas: en el mismo lugar que las justificaciones.
      provide: CatalogoRepositorio,
      inject: [CONFIGURACION],
      useFactory: ({ asignaturas, db }: Configuracion): CatalogoRepositorio => {
        // Lista inicial (versionada) con que se llena la BD la primera vez.
        const semilla = async () =>
          normalizarCatalogo(
            await leerCarreras(asignaturas.archivoCarreras),
            await leerCatalogo(asignaturas.archivo),
          );
        switch (db.driver) {
          case 'postgres':
            return new PostgresCatalogoRepositorio(obtenerPool(db.url!, db.ssl), semilla);
          case 'memoria':
            return new MemoriaCatalogoRepositorio(semilla);
          default:
            return new ArchivoCatalogoRepositorio(asignaturas.archivoBd, semilla);
        }
      },
    },
    {
      provide: FuenteAsignaturas,
      inject: [CONFIGURACION, CatalogoRepositorio],
      useFactory: (
        { asignaturas }: Configuracion,
        repositorio: CatalogoRepositorio,
      ): FuenteAsignaturas => {
        if (asignaturas.fuente === 'api') {
          if (!asignaturas.apiUrl) {
            throw new Error('ASIGNATURAS_FUENTE=api requiere ASIGNATURAS_API_URL');
          }
          return new ApiFuenteAsignaturas(asignaturas.apiUrl, asignaturas.apiToken);
        }
        return new BdFuenteAsignaturas(repositorio);
      },
    },
  ],
  exports: [AsignaturasService],
})
export class AsignaturasModule {}
