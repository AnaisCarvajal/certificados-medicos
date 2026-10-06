import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { CONFIGURACION, type Configuracion } from './config/configuracion';

async function bootstrap() {
  // Carga backend/.env si existe (en producción las variables vienen del entorno).
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get<Configuracion>(CONFIGURACION);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.corsOrigenes });
  // Detrás del proxy de Render/Docker, para que la IP y el protocolo del cliente sean los reales.
  app.set('trust proxy', 1);
  if (config.frontendDir && existsSync(config.frontendDir)) {
    servirFrontend(app, resolve(config.frontendDir));
  }
  app.enableShutdownHooks();
  await app.listen(config.puerto);
}
/**
 * Sirve el Angular compilado en la misma URL que la API: "/" es el formulario y "/api/..." el backend.
 * Cualquier ruta que no sea de la API ni un archivo existente devuelve index.html (rutas de Angular).
 */
function servirFrontend(app: NestExpressApplication, carpeta: string): void {
  app.useStaticAssets(carpeta, { index: false, maxAge: '1h' });
  const indice = join(carpeta, 'index.html');
  app.use(
    (
      req: { method: string; path: string },
      res: { sendFile(ruta: string): void },
      next: () => void,
    ) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) {
        res.sendFile(indice);
        return;
      }
      next();
    },
  );
}

void bootstrap();
