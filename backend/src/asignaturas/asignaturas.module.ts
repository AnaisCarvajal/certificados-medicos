import { Module } from '@nestjs/common';
import { CONFIGURACION } from '../config/configuracion';
import {
  AdminAsignaturasController,
  AdminCoordinadoresController,
  AsignaturasController,
} from './asignaturas.controller';
import { AsignaturasService } from './asignaturas.service';
import { CatalogoRepositorio, crearCatalogoRepositorio } from './catalogo.repositorio';

@Module({
  controllers: [AsignaturasController, AdminAsignaturasController, AdminCoordinadoresController],
  providers: [
    AsignaturasService,
    {
      // Carreras, coordinadores y asignaturas: en el mismo lugar que las justificaciones (según DB_DRIVER).
      provide: CatalogoRepositorio,
      inject: [CONFIGURACION],
      useFactory: crearCatalogoRepositorio,
    },
  ],
  exports: [AsignaturasService, CatalogoRepositorio],
})
export class AsignaturasModule {}
