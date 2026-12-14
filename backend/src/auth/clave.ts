import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Hash de contraseñas con scrypt (incluido en Node, diseñado para ser lento y caro de atacar por fuerza bruta).
 * Formato: `scrypt:N:r:p:sal:hash` (sal y hash en base64url). Sin "$" para poder escribirlo tal cual en un .env.
 * Nunca se guarda la contraseña: solo este hash, con una sal aleatoria distinta cada vez.
 */
const N = 2 ** 15; // costo (CPU y memoria)
const R = 8;
const P = 1;
const LARGO = 64;

function derivar(clave: string, sal: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(clave, sal, LARGO, { N: n, r, p, maxmem: 256 * n * r }, (error, clave) =>
      error ? reject(error) : resolve(clave),
    ),
  );
}

export async function hashClave(clave: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await derivar(clave.normalize('NFC'), sal, N, R, P);
  return ['scrypt', N, R, P, sal.toString('base64url'), hash.toString('base64url')].join(':');
}

/** ¿La contraseña corresponde al hash? Comparación en tiempo constante; un hash mal formado es siempre "no". */
export async function verificarClave(clave: string, guardado: string): Promise<boolean> {
  const [tipo, n, r, p, sal, hash] = guardado.split(':');
  if (tipo !== 'scrypt' || !sal || !hash) {
    return false;
  }
  const esperado = Buffer.from(hash, 'base64url');
  const calculado = await derivar(
    clave.normalize('NFC'),
    Buffer.from(sal, 'base64url'),
    Number(n),
    Number(r),
    Number(p),
  );
  return esperado.length === calculado.length && timingSafeEqual(esperado, calculado);
}
