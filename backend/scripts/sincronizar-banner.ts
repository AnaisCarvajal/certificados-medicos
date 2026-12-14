/**
 * Trae de Banner la malla de cada carrera con código de Banner y la deja en el catálogo (lo mismo que el botón
 * "Sincronizar con Banner" de /admin/asignaturas), sin levantar el servidor.
 *
 *   cd backend
 *   npm run banner:sincronizar
 *
 * Usa la BD y el acceso a Banner de backend/.env (o de las variables de la terminal):
 *   DB_DRIVER / DATABASE_URL           a qué BD escribir
 *   ARGOS_PROXY_URL / ARGOS_PROXY_TOKEN  acceso al proxy Argos de la universidad
 */
import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { HttpException } from '@nestjs/common';
import { crearCatalogoRepositorio } from '../src/asignaturas/catalogo.repositorio';
import { ArgosCliente } from '../src/banner/argos.cliente';
import { BannerService } from '../src/banner/banner.service';
import { cerrarPools } from '../src/comun/postgres';
import { cargarConfiguracion } from '../src/config/configuracion';

async function main(): Promise<void> {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  const config = cargarConfiguracion();
  const { banner, db } = config;
  const destino = db.driver === 'postgres' ? `PostgreSQL en ${new URL(db.url!).hostname}` : `DB_DRIVER=${db.driver}`;
  console.log(`Sincronizando con Banner → ${destino} (puede tardar un minuto)…`);

  const servicio = new BannerService(
    config,
    new ArgosCliente({ url: banner.url, token: banner.token, timeoutMs: banner.timeoutMs }),
    crearCatalogoRepositorio(config),
  );
  const resumen = await servicio.sincronizar();
  for (const c of resumen.carreras) {
    console.log(
      c.error
        ? `  ✗ ${c.nombre} (${c.codigoBanner}): ${c.error}`
        : `  ✓ ${c.nombre} (${c.codigoBanner}): ${c.asignaturas} asignaturas · mallas ${c.catalogos.join(', ')}`,
    );
  }
  console.log(
    `Listo: ${resumen.nuevas} nuevas, ${resumen.actualizadas} actualizadas, ${resumen.eliminadas} eliminadas. ` +
      `${resumen.sinCoordinador} asignatura(s) sin coordinador/a: asígnalos en /admin/asignaturas.`,
  );
  if (resumen.carreras.some((c) => c.error)) {
    process.exitCode = 2;
  }
}

main()
  .catch((error: unknown) => {
    const mensaje =
      error instanceof HttpException
        ? (error.getResponse() as { message?: string }).message ?? error.message
        : error instanceof Error
          ? error.message
          : String(error);
    console.error(`No se pudo sincronizar: ${mensaje}`);
    process.exitCode = 1;
  })
  .finally(() => cerrarPools());
