import { Module } from '@nestjs/common';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import { AsignaturasController } from './asignaturas.controller';
import { AsignaturasService } from './asignaturas.service';
import {
  ApiFuenteAsignaturas,
  ArchivoFuenteAsignaturas,
  FuenteAsignaturas,
} from './fuente-asignaturas';

@Module({
  controllers: [AsignaturasController],
  providers: [
    AsignaturasService,
    {
      provide: FuenteAsignaturas,
      inject: [CONFIGURACION],
      useFactory: ({ asignaturas }: Configuracion): FuenteAsignaturas => {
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
        return new ArchivoFuenteAsignaturas(asignaturas.archivo);
      },
    },
  ],
  exports: [AsignaturasService],
})
export class AsignaturasModule {}
