import { hashClave, verificarClave } from './clave';
import { crearToken, leerToken } from './sesion';

describe('contraseñas', () => {
  it('guarda solo un hash con sal aleatoria y lo verifica', async () => {
    const a = await hashClave('med**1412');
    const b = await hashClave('med**1412');
    expect(a).toMatch(/^scrypt:32768:8:1:[\w-]+:[\w-]+$/);
    expect(a).not.toContain('med**1412');
    expect(a).not.toBe(b); // otra sal → otro hash para la misma contraseña
    expect(await verificarClave('med**1412', a)).toBe(true);
    expect(await verificarClave('med**1413', a)).toBe(false);
    expect(await verificarClave('med**1412', 'no-es-un-hash')).toBe(false);
  });
});

describe('token de sesión', () => {
  const secreto = 'secreto-de-prueba';

  it('vale mientras no venza y no se altere', () => {
    const token = crearToken({ usuario: 'admin', expira: 2_000, version: 'v1' }, secreto);
    expect(leerToken(token, secreto, 1_000)).toEqual({ usuario: 'admin', expira: 2_000, version: 'v1' });
    expect(leerToken(token, secreto, 2_000)).toBeNull(); // vencido
    expect(leerToken(token, 'otro-secreto', 1_000)).toBeNull();
  });

  it('rechaza un token modificado (p. ej. para cambiar el usuario o el vencimiento)', () => {
    const token = crearToken({ usuario: 'admin', expira: 2_000, version: 'v1' }, secreto);
    const [, firma] = token.split('.');
    const falso = Buffer.from(JSON.stringify({ u: 'admin', e: 9_999_999_999_999, v: 'v1' })).toString('base64url');
    expect(leerToken(`${falso}.${firma}`, secreto, 1_000)).toBeNull();
    expect(leerToken('basura', secreto)).toBeNull();
  });
});
