import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { hashClave } from '../src/auth/clave';
import {
  CONFIRMACION_BORRAR_TODO,
  ListaAsignaturasSchema,
  ListaCarrerasSchema,
  ListaResumenSchema,
  MENSAJES,
  ResultadoJustificacionSchema,
} from '../src/contrato';
import {
  MENSAJES_RECHAZO,
  MENSAJE_REVISION,
} from '../src/verificacion/verificador';
import { crearPdfTexto } from './pdf-de-prueba';

const CERTIFICADO = crearPdfTexto([
  'CENTRO MEDICO NORTE',
  'CERTIFICADO MEDICO',
  'Dr. Juan Andrés Soto Pérez certifica que el paciente',
  'Anaís Valentina Rodríguez Pérez, RUT 12.345.678-5,',
  'fue atendido el 10/09/2026 y requiere reposo por 2 dias.',
]);

/** Dos asignaturas de coordinadores distintos (ver data/asignaturas.json). */
const CAMPOS: Record<string, string | string[]> = {
  nombreCompleto: 'Anaís Rodríguez Pérez',
  rut: '12.345.678-5',
  correo: 'anais.rodriguez@alumnos.ucn.cl',
  carrera: 'ENF',
  codigos: ['ENF-301', 'ENF-302'],
  nombreProfesional: 'Juan Soto',
  fechaDesde: '2026-09-10',
  fechaHasta: '2026-09-11',
  declaracionVeraz: 'true',
  consentimientoDatos: 'true',
};

describe('Justificaciones (e2e)', () => {
  let app: INestApplication<App>;
  let carpeta: string;

  beforeAll(async () => {
    carpeta = await mkdtemp(join(tmpdir(), 'justificaciones-e2e-'));
    Object.assign(process.env, {
      DB_DRIVER: 'memoria',
      NOTIFICACIONES_HABILITADAS: 'false',
      ADMIN_TOKEN: 'token-de-prueba',
      // Inicio de sesión del panel: usuario "admin" con la contraseña "clave-de-prueba".
      ADMIN_USUARIO: 'admin',
      ADMIN_CLAVE_HASH: await hashClave('clave-de-prueba'),
      SESION_SECRETO: 'secreto-de-prueba',
      // Sin acceso a Banner en los tests (aunque la terminal lo tenga configurado).
      ARGOS_PROXY_URL: '',
      ARGOS_PROXY_TOKEN: '',
      // Los casos usan fechas fijas (septiembre de 2026): sin control de plazo.
      PLAZO_ENVIO_DIAS: 'no',
      DOCUMENTOS_DIR: join(carpeta, 'docs'),
      MAIL_OUTBOX_DIR: join(carpeta, 'outbox'),
    });
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await rm(carpeta, { recursive: true, force: true });
  });

  /** Envía como lo hace el navegador: un campo por valor (una lista = el mismo campo repetido). */
  const enviar = (
    campos: Record<string, string | string[] | undefined>,
    documento: Buffer,
    nombre = 'certificado.pdf',
  ) => {
    const req = request(app.getHttpServer()).post('/api/justificaciones');
    for (const [campo, valor] of Object.entries(campos)) {
      for (const item of [valor ?? []].flat()) {
        req.field(campo, item);
      }
    }
    return req.attach('documento', documento, nombre);
  };

  it('GET /api/carreras entrega las carreras de la BD', async () => {
    const { body } = await request(app.getHttpServer()).get('/api/carreras').expect(200);
    const carreras = ListaCarrerasSchema.parse(body);
    expect(carreras.map((c) => [c.codigo, c.codigoBanner]).sort()).toEqual([
      ['ENF', '8516'],
      ['KIN', '8906'],
      ['NUT', '8526'],
    ]);
  });

  it('GET /api/asignaturas cumple el contrato y no expone correos', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/api/asignaturas')
      .expect(200);
    expect(ListaAsignaturasSchema.parse(body).length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toContain('@');
  });

  const panel = (
    metodo: 'get' | 'post' | 'patch' | 'delete',
    ruta: string,
    token = 'token-de-prueba',
  ) =>
    request(app.getHttpServer())
      [metodo](`/api/admin/panel${ruta}`)
      .set('x-admin-token', token);

  const documento = (id: string) =>
    request(app.getHttpServer())
      .get(`/api/admin/justificaciones/${id}/documento`)
      .set('x-admin-token', 'token-de-prueba');

  /** Folios de lo que pasó la verificación automática (quedan EN_REVISION). */
  const folios: Record<'varias' | 'corregida', string> = {
    varias: '',
    corregida: '',
  };

  it('deja en revisión varias asignaturas con un certificado y no permite duplicar días que se cruzan', async () => {
    const { body } = await enviar(CAMPOS, CERTIFICADO).expect(201);
    const resultado = ResultadoJustificacionSchema.parse(body);
    expect(resultado.estado).toBe('EN_REVISION');
    expect(resultado.observaciones).toEqual([MENSAJE_REVISION]);
    folios.varias = resultado.id!;
    // Mientras está en revisión, ya bloquea un segundo envío para los mismos días.
    await enviar(CAMPOS, CERTIFICADO).expect(409);
    // Una de las asignaturas ya estaba justificada el 11: también es duplicado.
    const cruce = await enviar(
      { ...CAMPOS, codigos: ['ENF-302'], fechaDesde: '2026-09-11', fechaHasta: '' },
      CERTIFICADO,
    ).expect(409);
    expect(cruce.body.message).toContain('Enfermería Médico-Quirúrgica');
  });

  it('rechaza indicando qué falta y no guarda el envío', async () => {
    const { body: antes } = await panel('get', '/justificaciones').expect(200);
    const { body } = await enviar(
      {
        ...CAMPOS,
        carrera: 'KIN',
        codigos: 'KIN-401',
        nombreProfesional: 'Pedro Castillo',
      },
      CERTIFICADO,
    ).expect(201);
    expect(body.estado).toBe('RECHAZADA');
    expect(body.id).toBeUndefined();
    expect(body.observaciones[0]).toContain('Pedro Castillo');
    const { body: despues } = await panel('get', '/justificaciones');
    expect(despues).toHaveLength(antes.length);
  });

  it('sin revisión manual: rechaza diciendo por qué si el certificado trae otro RUT o ya lo usó otro RUT', async () => {
    // Otro archivo (otro hash) para probar solo la regla del RUT.
    const otroCertificado = crearPdfTexto([
      'CLINICA DEL NORTE',
      'CERTIFICADO MEDICO',
      'Dr. Juan Andrés Soto Pérez certifica que el paciente',
      'Anaís Valentina Rodríguez Pérez, RUT 12.345.678-5,',
      'fue atendida el 10/09/2026 y requiere reposo por 2 dias.',
    ]);
    const rutDistinto = await enviar(
      { ...CAMPOS, carrera: 'NUT', rut: '11.111.111-1', codigos: ['NUT-210'] },
      otroCertificado,
    ).expect(201);
    expect(rutDistinto.body.estado).toBe('RECHAZADA');
    expect(rutDistinto.body.observaciones).toEqual([
      MENSAJES_RECHAZO.rutDistinto,
    ]);

    // Corrige su RUT y vuelve a subir el MISMO archivo: el intento rechazado no lo bloquea.
    const corregido = await enviar(
      { ...CAMPOS, carrera: 'NUT', codigos: ['NUT-210'] },
      otroCertificado,
    ).expect(201);
    expect(corregido.body.estado).toBe('EN_REVISION');
    folios.corregida = corregido.body.id;

    // El primer certificado ya lo presentó el RUT 12.345.678-5 (y sigue en revisión).
    const repetido = await enviar(
      { ...CAMPOS, carrera: 'NUT', rut: '11.111.111-1', codigos: ['NUT-211'] },
      CERTIFICADO,
    ).expect(201);
    expect(repetido.body.estado).toBe('RECHAZADA');
    expect(repetido.body.observaciones).toContain(
      MENSAJES_RECHAZO.documentoRepetido,
    );
  });

  it('valida los campos y el archivo con el contrato', async () => {
    const campos = await enviar(
      {
        ...CAMPOS,
        rut: '12.345.678-0',
        correo: 'anais@gmail.com',
        codigos: undefined,
        consentimientoDatos: undefined,
      },
      CERTIFICADO,
    ).expect(400);
    expect(campos.body.errores).toEqual({
      rut: MENSAJES.rut,
      correo: MENSAJES.correo,
      codigos: MENSAJES.asignaturas,
      consentimientoDatos: MENSAJES.consentimiento,
    });
    const inexistente = await enviar(
      { ...CAMPOS, codigos: ['99999'] },
      CERTIFICADO,
    ).expect(400);
    expect(inexistente.body.errores).toEqual({
      codigos: 'No existe la asignatura con código 99999',
    });
    const carreraInexistente = await enviar(
      { ...CAMPOS, carrera: 'XYZ' },
      CERTIFICADO,
    ).expect(400);
    expect(carreraInexistente.body.errores).toEqual({ carrera: MENSAJES.carrera });
    const otraCarrera = await enviar(
      { ...CAMPOS, codigos: ['ENF-301', 'KIN-401'] },
      CERTIFICADO,
    ).expect(400);
    expect(otraCarrera.body.errores).toEqual({
      codigos: 'Biomecánica no es de la carrera Enfermería',
    });
    const archivo = await enviar(
      { ...CAMPOS, codigos: ['KIN-402'] },
      Buffer.from('no soy un pdf'),
      'x.pdf',
    ).expect(400);
    expect(archivo.body.errores).toEqual({
      documento: 'El archivo no es un PDF válido',
    });
  });

  const avisar = () =>
    request(app.getHttpServer())
      .post('/api/admin/notificaciones/enviar')
      .set('x-admin-token', 'token-de-prueba')
      .expect(200);

  it('protege las rutas de revisión y no avisa nada mientras esté en revisión', async () => {
    await request(app.getHttpServer())
      .get('/api/admin/justificaciones')
      .expect(403);
    await documento(folios.varias).set('x-admin-token', 'otro').expect(403);
    expect((await avisar()).body).toEqual({ correos: 0, asignaturas: 0, sinCoordinador: 0 });
  });

  it('muestra el PDF en revisión; al decidir lo borra y conserva la trazabilidad', async () => {
    const pdf = await documento(folios.varias).expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    // Rechazar exige el motivo.
    const sinMotivo = await panel(
      'patch',
      `/justificaciones/${folios.corregida}/revision`,
    )
      .send({ decision: 'RECHAZADA', comentario: '  ' })
      .expect(400);
    expect(sinMotivo.body.errores).toEqual({
      comentario: 'Escribe el motivo del rechazo',
    });

    const aprobada = await panel(
      'patch',
      `/justificaciones/${folios.varias}/revision`,
    )
      .send({ decision: 'APROBADA' })
      .expect(200);
    expect(aprobada.body).toMatchObject({
      estado: 'APROBADA',
      documentoDisponible: false,
      revision: { decision: 'APROBADA' },
    });
    await documento(folios.varias).expect(404);
    // Solo se decide una vez.
    await panel('patch', `/justificaciones/${folios.varias}/revision`)
      .send({ decision: 'RECHAZADA', comentario: 'otra cosa' })
      .expect(409);

    const motivo = 'El certificado parece editado: el timbre no corresponde.';
    const rechazada = await panel(
      'patch',
      `/justificaciones/${folios.corregida}/revision`,
    )
      .send({ decision: 'RECHAZADA', comentario: motivo })
      .expect(200);
    expect(rechazada.body).toMatchObject({
      estado: 'RECHAZADA',
      documentoDisponible: false,
      observaciones: [motivo],
      revision: { decision: 'RECHAZADA', comentario: motivo },
    });
    await documento(folios.corregida).expect(404);
  });

  it('avisa a cada coordinación una vez, solo lo aprobado por la persona revisora', async () => {
    const { body } = await avisar();
    // La aprobada tiene 2 asignaturas (2 coordinadores); la rechazada en revisión no se avisa.
    expect(body).toEqual({ correos: 2, asignaturas: 2, sinCoordinador: 0 });
    const correos = await readdir(join(carpeta, 'outbox'));
    expect(correos).toHaveLength(2);
    expect(correos.join(' ')).toContain('coordinacion.fundamentos@example.com');
    expect(correos.join(' ')).toContain(
      'coordinacion.medquirurgica@example.com',
    );
    expect((await avisar()).body).toEqual({ correos: 0, asignaturas: 0, sinCoordinador: 0 });
  });

  describe('panel de administración', () => {
    const admin = panel;

    it('exige el token', async () => {
      await admin('get', '/justificaciones', 'otro-token').expect(403);
    });

    it('lista solo el resumen, sin datos sensibles', async () => {
      const { body } = await admin('get', '/justificaciones').expect(200);
      const lista = ListaResumenSchema.parse(body);
      expect(lista.length).toBeGreaterThan(0);
      const texto = JSON.stringify(body);
      expect(texto).not.toContain('@'); // ni correo del estudiante ni de coordinación
      expect(texto).not.toContain('Juan Soto'); // ni el profesional
      expect(texto).not.toContain('sha256');
      expect(texto).not.toContain('verificacion');
      const aprobada = lista.find((r) => r.estado === 'APROBADA')!;
      expect(aprobada.asignaturas[0]).toMatchObject({ avisada: true });
    });

    it('borra una justificación y luego todas (con confirmación)', async () => {
      const { body: antes } = await admin('get', '/justificaciones');
      await admin('delete', `/justificaciones/${antes[0].id}`).expect(204);
      await admin('delete', `/justificaciones/${antes[0].id}`).expect(404);

      await admin('post', '/borrar-todo')
        .send({ confirmacion: 'borrar' })
        .expect(400);
      const { body: resultado } = await admin('post', '/borrar-todo')
        .send({ confirmacion: CONFIRMACION_BORRAR_TODO })
        .expect(200);
      expect(resultado).toEqual({ eliminadas: antes.length - 1 });
      const { body: despues } = await admin('get', '/justificaciones');
      expect(despues).toEqual([]);
    });
  });

  describe('catálogo: carreras, coordinadores y asignaturas (/admin)', () => {
    const admin = (
      metodo: 'get' | 'post' | 'put' | 'delete',
      ruta: string,
      token = 'token-de-prueba',
    ) =>
      request(app.getHttpServer())
        [metodo](`/api/admin${ruta}`)
        .set('x-admin-token', token);

    let pedro = '';

    it('exige el token', async () => {
      await admin('get', '/asignaturas', 'otro-token').expect(403);
      await admin('get', '/coordinadores', 'otro-token').expect(403);
      await admin('post', '/coordinadores', 'otro-token').send({}).expect(403);
    });

    it('crea un coordinador/a (correo normalizado y único)', async () => {
      const { body } = await admin('post', '/coordinadores')
        .send({ nombre: 'Pedro Rojas', correo: ' Pedro.Rojas@UCN.cl ' })
        .expect(201);
      expect(body).toMatchObject({ nombre: 'Pedro Rojas', correo: 'pedro.rojas@ucn.cl', asignaturas: 0 });
      pedro = body.id;
      const repetido = await admin('post', '/coordinadores')
        .send({ nombre: 'Otro', correo: 'pedro.rojas@ucn.cl' })
        .expect(409);
      expect(repetido.body.errores.correo).toContain('Pedro Rojas');
    });

    it('crea una asignatura con ese coordinador/a y la muestra en el formulario (sin el correo)', async () => {
      const { body } = await admin('post', '/asignaturas')
        .send({ codigo: '45001', nombre: 'Kinesiología Deportiva', carreras: ['KIN'], coordinadorId: pedro })
        .expect(201);
      expect(body).toMatchObject({
        coordinadorId: pedro,
        coordinador: 'Pedro Rojas',
        coordinadorEmail: 'pedro.rojas@ucn.cl',
      });

      const { body: publicas } = await request(app.getHttpServer()).get('/api/asignaturas').expect(200);
      expect(ListaAsignaturasSchema.parse(publicas).find((a) => a.codigo === '45001')).toEqual({
        codigo: '45001',
        nombre: 'Kinesiología Deportiva',
        coordinador: 'Pedro Rojas',
        carreras: [{ carrera: 'KIN', semestre: null }],
      });
      expect(JSON.stringify(publicas)).not.toContain('@');
    });

    it('valida la asignatura: formato del código, que la carrera y el coordinador/a existan, y que el código no se repita', async () => {
      const codigoMalo = await admin('post', '/asignaturas')
        .send({ codigo: 'NO VALIDO', nombre: 'X', carreras: ['KIN'], coordinadorId: pedro })
        .expect(400);
      expect(Object.keys(codigoMalo.body.errores)).toEqual(['codigo']);
      const referencias = await admin('post', '/asignaturas')
        .send({ codigo: '45002', nombre: 'X', carreras: ['XYZ'], coordinadorId: 'no-existe' })
        .expect(400);
      expect(Object.keys(referencias.body.errores).sort()).toEqual(['carreras', 'coordinadorId']);
      const repetida = await admin('post', '/asignaturas')
        .send({ codigo: '45001', nombre: 'X', carreras: ['KIN'], coordinadorId: pedro })
        .expect(409);
      expect(repetida.body.errores.codigo).toContain('ya existe');
    });

    it('cambiar el correo del coordinador/a lo cambia en todas sus asignaturas', async () => {
      await admin('put', `/coordinadores/${pedro}`)
        .send({ nombre: 'Pedro Rojas', correo: 'projas@ucn.cl' })
        .expect(200);
      const { body } = await admin('get', '/asignaturas').expect(200);
      expect(body.find((a: { codigo: string }) => a.codigo === '45001')).toMatchObject({
        coordinadorEmail: 'projas@ucn.cl',
      });
      const { body: lista } = await admin('get', '/coordinadores').expect(200);
      expect(lista.find((c: { id: string }) => c.id === pedro)).toMatchObject({ asignaturas: 1 });
    });

    it('no elimina un coordinador/a con asignaturas; sí después de quitárselas', async () => {
      const conAsignaturas = await admin('delete', `/coordinadores/${pedro}`).expect(409);
      expect(conAsignaturas.body.message).toContain('1 asignatura');
      await admin('put', '/asignaturas/99999')
        .send({ nombre: 'X', carreras: ['KIN'], coordinadorId: pedro })
        .expect(404);
      await admin('delete', '/asignaturas/45001').expect(204);
      await admin('delete', '/asignaturas/45001').expect(404);
      await admin('delete', `/coordinadores/${pedro}`).expect(204);
      await admin('delete', `/coordinadores/${pedro}`).expect(404);
    });
  });

  describe('Banner', () => {
    const admin = (metodo: 'get' | 'post' | 'delete', ruta: string) =>
      request(app.getHttpServer())[metodo](`/api/admin${ruta}`).set('x-admin-token', 'token-de-prueba');

    it('sin ARGOS_PROXY_URL/TOKEN informa que no está configurado y no sincroniza', async () => {
      await request(app.getHttpServer()).get('/api/admin/banner').expect(403);
      expect((await admin('get', '/banner').expect(200)).body).toEqual({ configurado: false });
      const { body } = await admin('post', '/banner/sincronizar').expect(409);
      expect(body.message).toContain('ARGOS_PROXY_URL');
    });

    it('una asignatura puede quedar sin coordinador/a (como las que llegan de Banner)', async () => {
      await admin('post', '/asignaturas')
        .send({ codigo: 'DCSP-00210', nombre: 'Salud Pública', carreras: ['ENF', 'KIN'], coordinadorId: null })
        .expect(201);
      const { body } = await request(app.getHttpServer()).get('/api/asignaturas').expect(200);
      expect(body.find((a: { codigo: string }) => a.codigo === 'DCSP-00210')).toEqual({
        codigo: 'DCSP-00210',
        nombre: 'Salud Pública',
        coordinador: null,
        carreras: [
          { carrera: 'ENF', semestre: null },
          { carrera: 'KIN', semestre: null },
        ],
      });
      await admin('delete', '/asignaturas/DCSP-00210').expect(204);
    });
  });

  // Al final: el último caso bloquea la IP de los tests por 15 minutos.
  describe('inicio de sesión del panel', () => {
    const login = (usuario: string, clave: string) =>
      request(app.getHttpServer()).post('/api/admin/sesion').send({ usuario, clave });

    it('rechaza usuario o contraseña incorrectos sin decir cuál falló', async () => {
      const malaClave = await login('admin', 'otra-clave').expect(401);
      const malUsuario = await login('otro', 'clave-de-prueba').expect(401);
      expect(malaClave.body.message).toBe('Usuario o contraseña incorrectos');
      expect(malUsuario.body.message).toBe(malaClave.body.message);
      await login('', '').expect(400);
    });

    it('con la contraseña correcta entrega un token que abre el panel', async () => {
      const { body } = await login(' ADMIN ', 'clave-de-prueba').expect(200);
      expect(body).toMatchObject({ usuario: 'admin', token: expect.any(String) });
      expect(body.expira).toBeGreaterThan(Date.now());
      expect(JSON.stringify(body)).not.toContain('clave-de-prueba');

      const conToken = (ruta: string, token: string) =>
        request(app.getHttpServer()).get(ruta).set('x-admin-token', token);
      await conToken('/api/admin/panel/justificaciones', body.token).expect(200);
      expect((await conToken('/api/admin/sesion', body.token).expect(200)).body).toEqual({ usuario: 'admin' });
      // Un token alterado o inventado no sirve.
      await conToken('/api/admin/panel/justificaciones', `${body.token}x`).expect(403);
      await conToken('/api/admin/panel/justificaciones', 'inventado').expect(403);
    });

    it('cambia la contraseña desde el panel y cierra las demás sesiones abiertas', async () => {
      const cambiar = (token: string, cuerpo: object) =>
        request(app.getHttpServer()).put('/api/admin/sesion/clave').set('x-admin-token', token).send(cuerpo);
      const panel = (token: string) =>
        request(app.getHttpServer()).get('/api/admin/panel/justificaciones').set('x-admin-token', token);

      const secretaria = (await login('admin', 'clave-de-prueba').expect(200)).body.token;
      const jefe = (await login('admin', 'clave-de-prueba').expect(200)).body.token;

      await cambiar(jefe, { claveActual: 'clave-de-prueba', claveNueva: 'corta' }).expect(400);
      const malaActual = await cambiar(jefe, { claveActual: 'otra', claveNueva: 'nueva-clave-2026' }).expect(400);
      expect(malaActual.body.errores).toEqual({ claveActual: 'La contraseña actual no es correcta' });
      await cambiar('', { claveActual: 'clave-de-prueba', claveNueva: 'nueva-clave-2026' }).expect(403);

      const { body } = await cambiar(jefe, { claveActual: 'clave-de-prueba', claveNueva: 'nueva-clave-2026' }).expect(200);
      // Quien la cambió sigue dentro con la sesión nueva; las sesiones anteriores (en cualquier equipo) ya no sirven.
      await panel(body.token).expect(200);
      await panel(jefe).expect(403);
      await panel(secretaria).expect(403);
      await login('admin', 'clave-de-prueba').expect(401);
      await login('admin', 'nueva-clave-2026').expect(200);
    });

    it('tras 5 intentos fallidos bloquea, aunque después se escriba la contraseña correcta', async () => {
      for (let i = 0; i < 5; i++) {
        await login('admin', `mala-${i}`).expect(401);
      }
      const bloqueado = await login('admin', 'clave-de-prueba').expect(429);
      expect(bloqueado.body.message).toContain('Demasiados intentos');
    });
  });
});
