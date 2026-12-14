/**
 * Genera el hash de la contraseña del panel (/admin). La contraseña nunca se guarda: solo su hash.
 *
 *   cd backend
 *   npm run admin:clave                 → pide la contraseña (sin mostrarla) e imprime ADMIN_CLAVE_HASH=...
 *   npm run admin:clave -- --guardar    → además la escribe en backend/.env (y crea SESION_SECRETO si falta)
 *
 * Después, reinicia el backend. En producción, copia ADMIN_CLAVE_HASH y SESION_SECRETO a sus variables de entorno.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { hashClave } from '../src/auth/clave';

/** Lee una línea sin mostrar lo que se escribe (como al pedir una contraseña). */
function preguntarOculto(pregunta: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(pregunta);
    const entrada = process.stdin;
    let texto = '';
    const alEscribir = (dato: Buffer) => {
      for (const caracter of dato.toString('utf8')) {
        if (caracter === '\r' || caracter === '\n') {
          entrada.setRawMode?.(false);
          entrada.pause();
          entrada.off('data', alEscribir);
          process.stdout.write('\n');
          resolve(texto);
          return;
        }
        if (caracter === '\u0003') process.exit(130); // Ctrl+C
        texto = caracter === '\u007f' || caracter === '\b' ? texto.slice(0, -1) : texto + caracter;
      }
    };
    entrada.setRawMode?.(true);
    entrada.resume();
    entrada.on('data', alEscribir);
  });
}

/** Reemplaza (o agrega) una variable en el texto de un .env. */
function conVariable(env: string, nombre: string, valor: string): string {
  const linea = `${nombre}=${valor}`;
  const patron = new RegExp(`^${nombre}=.*$`, 'm');
  return patron.test(env) ? env.replace(patron, linea) : `${env.trimEnd()}${env.trim() ? '\n' : ''}${linea}\n`;
}

async function main(): Promise<void> {
  const clave = await preguntarOculto('Nueva contraseña del panel: ');
  if (clave.length < 8) {
    throw new Error('Usa al menos 8 caracteres.');
  }
  if ((await preguntarOculto('Repítela: ')) !== clave) {
    throw new Error('Las contraseñas no coinciden.');
  }
  const hash = await hashClave(clave);

  if (!process.argv.includes('--guardar')) {
    console.log(`\nADMIN_CLAVE_HASH=${hash}`);
    console.log('Cópialo en backend/.env (o en las variables del servidor) y reinicia el backend.');
    return;
  }
  let env = existsSync('.env') ? readFileSync('.env', 'utf8') : '';
  env = conVariable(env, 'ADMIN_CLAVE_HASH', hash);
  if (!/^SESION_SECRETO=./m.test(env)) {
    env = conVariable(env, 'SESION_SECRETO', randomBytes(32).toString('base64url'));
  }
  writeFileSync('.env', env, 'utf8');
  console.log('Guardado en backend/.env (ADMIN_CLAVE_HASH y SESION_SECRETO). Reinicia el backend.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
