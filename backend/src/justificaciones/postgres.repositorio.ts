import type { Pool } from 'pg';
import { prepararEsquema } from '../comun/postgres';
import {
  type Estado,
  type RegistroJustificacion,
  RegistroJustificacionSchema,
} from '../contrato';
import { AlmacenDocumentos } from './almacen-documentos';
import { JustificacionesRepositorio } from './justificaciones.repositorio';

/**
 * Justificaciones en PostgreSQL (DB_DRIVER=postgres).
 * Cumple el mismo contrato que el archivo JSON: el servicio no sabe qué BD hay detrás.
 */
export class PostgresJustificacionesRepositorio extends JustificacionesRepositorio {
  constructor(private readonly pool: Pool) {
    super();
  }

  async guardar(registro: RegistroJustificacion): Promise<void> {
    await prepararEsquema(this.pool);
    await this.pool.query(
      `INSERT INTO justificaciones (id, rut, estado, fecha_desde, fecha_hasta, sha256, creada_en, datos)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET
         estado = EXCLUDED.estado,
         fecha_desde = EXCLUDED.fecha_desde,
         fecha_hasta = EXCLUDED.fecha_hasta,
         datos = EXCLUDED.datos`,
      [
        registro.id,
        registro.alumno.rut,
        registro.estado,
        registro.fechaDesde,
        registro.fechaHasta ?? null,
        registro.documento.sha256,
        registro.creadaEn,
        JSON.stringify(registro),
      ],
    );
  }

  async buscarPorId(id: string): Promise<RegistroJustificacion | undefined> {
    const [registro] = await this.consultar(
      'SELECT datos FROM justificaciones WHERE id = $1',
      [id],
    );
    return registro;
  }

  listar(filtro: { estado?: Estado } = {}): Promise<RegistroJustificacion[]> {
    return filtro.estado
      ? this.consultar(
          'SELECT datos FROM justificaciones WHERE estado = $1 ORDER BY creada_en DESC',
          [filtro.estado],
        )
      : this.consultar(
          'SELECT datos FROM justificaciones ORDER BY creada_en DESC',
        );
  }

  buscarPorHashDocumento(sha256: string): Promise<RegistroJustificacion[]> {
    return this.consultar(
      'SELECT datos FROM justificaciones WHERE sha256 = $1 ORDER BY creada_en DESC',
      [sha256],
    );
  }

  async eliminar(id: string): Promise<boolean> {
    await prepararEsquema(this.pool);
    const { rowCount } = await this.pool.query(
      'DELETE FROM justificaciones WHERE id = $1',
      [id],
    );
    return (rowCount ?? 0) > 0;
  }

  async eliminarTodas(): Promise<number> {
    await prepararEsquema(this.pool);
    const { rowCount } = await this.pool.query('DELETE FROM justificaciones');
    return rowCount ?? 0;
  }

  /** Cada fila se valida con el schema del contrato: si alguien edita la BD a mano, se nota al leer. */
  private async consultar(
    sql: string,
    parametros: unknown[] = [],
  ): Promise<RegistroJustificacion[]> {
    await prepararEsquema(this.pool);
    const { rows } = await this.pool.query<{ datos: string }>(sql, parametros);
    return rows.map((fila) =>
      RegistroJustificacionSchema.parse(JSON.parse(fila.datos)),
    );
  }
}

/**
 * PDFs en revisión guardados en la misma BD (tabla `documentos`).
 * Útil en servidores con disco efímero (como el plan gratuito de Render), donde una carpeta se borra en cada reinicio.
 */
export class PostgresAlmacenDocumentos extends AlmacenDocumentos {
  constructor(private readonly pool: Pool) {
    super();
  }

  async guardar(id: string, pdf: Uint8Array): Promise<string> {
    await prepararEsquema(this.pool);
    const referencia = `${id}.pdf`;
    await this.pool.query(
      `INSERT INTO documentos (referencia, contenido, creado_en) VALUES ($1, $2, $3)
       ON CONFLICT (referencia) DO UPDATE SET contenido = EXCLUDED.contenido`,
      [referencia, Buffer.from(pdf), new Date().toISOString()],
    );
    return referencia;
  }

  async leer(referencia: string): Promise<Buffer> {
    await prepararEsquema(this.pool);
    const { rows } = await this.pool.query<{ contenido: Buffer }>(
      'SELECT contenido FROM documentos WHERE referencia = $1',
      [referencia],
    );
    if (!rows[0]) {
      throw new Error(`Documento ${referencia} no encontrado`);
    }
    return rows[0].contenido;
  }

  async eliminar(referencia: string): Promise<void> {
    await prepararEsquema(this.pool);
    await this.pool.query('DELETE FROM documentos WHERE referencia = $1', [
      referencia,
    ]);
  }
}
