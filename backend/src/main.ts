import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { CONFIGURACION, type Configuracion } from './config/configuracion';

async function bootstrap() {
  // Carga backend/.env si existe (en producción las variables vienen del entorno).
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  const app = await NestFactory.create(AppModule);
  const config = app.get<Configuracion>(CONFIGURACION);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.corsOrigenes });
  app.enableShutdownHooks();
  await app.listen(config.puerto);
}
void bootstrap();
