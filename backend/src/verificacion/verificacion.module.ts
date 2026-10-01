import { Module } from '@nestjs/common';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import { LectorDocumento, LectorPdfLocal } from './lector-documento';

@Module({
  providers: [
    {
      provide: LectorDocumento,
      inject: [CONFIGURACION],
      // Para cambiar de motor (Hugging Face, servicio OCR externo…) basta con devolver otra implementación aquí.
      useFactory: (config: Configuracion) =>
        new LectorPdfLocal(config.verificacion.maxPaginasOcr),
    },
  ],
  exports: [LectorDocumento],
})
export class VerificacionModule {}
