import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import {
  ListaAsignaturasSchema,
  ResultadoJustificacionSchema,
} from '../src/contrato';
import { crearPdfTexto } from './pdf-de-prueba';

const CERTIFICADO = crearPdfTexto([
  'CENTRO MEDICO NORTE',
  'CERTIFICADO MEDICO',
  'Dr. Juan Andrés Soto Pérez certifica que el paciente',
  'Anaís Valentina Rodríguez Pérez, RUT 12.345.678-5,',
  'fue atendido el 10/09/2026 y requiere reposo por 2 dias.',
]);

const CAMPOS = {
  nombreCompleto: 'Anaís Rodríguez Pérez',
  rut: '12.345.678-5',
  carrera: 'ICCI',
  nrc: '21346',
  nombreProfesional: 'Juan Soto',
  fechaDesde: '2026-09-10',
  fechaHasta: '2026-09-11',
  tipoActividad: 'Cátedra',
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

  const enviar = (
    campos: Record<string, string>,
    documento: Buffer,
    nombre = 'certificado.pdf',
  ) => {
    const req = request(app.getHttpServer()).post('/api/justificaciones');
    for (const [campo, valor] of Object.entries(campos))
      req.field(campo, valor);
    return req.attach('documento', documento, nombre);
  };

  it('GET /api/asignaturas cumple el contrato y no expone correos', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/api/asignaturas')
      .expect(200);
    expect(ListaAsignaturasSchema.parse(body).length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toContain('@');
  });

  it('aprueba un certificado que coincide y no permite duplicarlo', async () => {
    const { body } = await enviar(CAMPOS, CERTIFICADO).expect(201);
    expect(ResultadoJustificacionSchema.parse(body).estado).toBe('APROBADA');
    await enviar(CAMPOS, CERTIFICADO).expect(409);
  });

  it('rechaza indicando qué falta', async () => {
    const { body } = await enviar(
      { ...CAMPOS, nrc: '21345', nombreProfesional: 'Pedro Castillo' },
      CERTIFICADO,
    ).expect(201);
    expect(body.estado).toBe('RECHAZADA');
    expect(body.observaciones[0]).toContain('Pedro Castillo');
  });

  it('valida los campos y el archivo con el contrato', async () => {
    const campos = await enviar(
      { ...CAMPOS, rut: '12.345.678-0' },
      CERTIFICADO,
    ).expect(400);
    expect(campos.body.errores).toEqual({
      rut: 'Ingresa un RUT válido, por ejemplo 12.345.678-5',
    });
    const archivo = await enviar(
      { ...CAMPOS, nrc: '21347' },
      Buffer.from('no soy un pdf'),
      'x.pdf',
    ).expect(400);
    expect(archivo.body.errores).toEqual({
      documento: 'El archivo no es un PDF válido',
    });
  });

  it('protege las rutas de revisión y envía el resumen a coordinación', async () => {
    await request(app.getHttpServer())
      .get('/api/admin/justificaciones')
      .expect(403);
    const { body } = await request(app.getHttpServer())
      .post('/api/admin/notificaciones/enviar')
      .set('x-admin-token', 'token-de-prueba')
      .expect(200);
    expect(body).toEqual({ correos: 1, justificaciones: 1 });
    expect(await readdir(join(carpeta, 'outbox'))).toEqual([
      expect.stringContaining('coordinacion.bd@example.com'),
    ]);
  });
});
