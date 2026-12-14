/**
 * Cliente del proxy Argos de la universidad (reportes sobre Banner). Adaptado de FAEDUC-etl/src/argos.js:
 * mismo protocolo (POST de formulario con DataBlock + variables, token Bearer), una consulta a la vez,
 * pausa mínima entre consultas y reintentos ante 429/502/503.
 */

export interface ConfigArgos {
  url?: string;
  token?: string;
  timeoutMs: number;
  /** Pausa mínima entre consultas, para no sobrecargar el proxy. */
  pausaMs?: number;
  reintentos?: number;
}

/** Respuesta de Argos convertida a filas `{ CAMPO: valor }`. */
export interface ResultadoArgos {
  campos: string[];
  filas: Record<string, unknown>[];
}

export interface VariableArgos {
  Name: string;
  Value: string | number | null;
  Type: 'WideString' | 'Integer' | 'String';
}

export const texto = (Name: string, Value: string | null): VariableArgos => ({
  Name,
  Value,
  Type: 'WideString',
});

const esperar = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class ErrorArgos extends Error {
  constructor(
    mensaje: string,
    readonly reintentable = false,
  ) {
    super(mensaje);
  }
}

/** Argos responde `{ data: { Fields: [{Name}], Records: [[...]] } }` (o sin `data`). */
export function transformarRespuesta(cuerpo: unknown): ResultadoArgos {
  const crudo = (cuerpo as { data?: unknown })?.data ?? cuerpo;
  const { Fields, Records } = (crudo ?? {}) as { Fields?: unknown; Records?: unknown };
  if (!Array.isArray(Fields) || !Array.isArray(Records) || Records.some((r) => !Array.isArray(r))) {
    throw new ErrorArgos('Estructura de respuesta Argos inesperada');
  }
  const campos = (Fields as { Name?: string; name?: string }[]).map(
    (f, i) => f.Name ?? f.name ?? `campo_${i}`,
  );
  return {
    campos,
    filas: (Records as unknown[][]).map((registro) =>
      Object.fromEntries(campos.map((campo, i) => [campo, registro[i]])),
    ),
  };
}

export class ArgosCliente {
  private ultima = 0;
  private cola: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly config: ConfigArgos,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  get configurado(): boolean {
    return !!(this.config.url && this.config.token);
  }

  /** Una sola consulta activa a la vez, aunque lleguen varias juntas. */
  consultar(id: number, sql: string, variables: VariableArgos[] = []): Promise<ResultadoArgos> {
    const resultado = this.cola.then(() => this.pedir(id, sql, variables));
    this.cola = resultado.catch(() => undefined);
    return resultado;
  }

  private async pedir(id: number, sql: string, variables: VariableArgos[]): Promise<ResultadoArgos> {
    const { url, token, timeoutMs, pausaMs = 1000, reintentos = 3 } = this.config;
    if (!url || !token) {
      throw new ErrorArgos('Falta configurar ARGOS_PROXY_URL y ARGOS_PROXY_TOKEN');
    }
    for (let intento = 0; ; intento++) {
      await esperar(Math.max(0, pausaMs - (Date.now() - this.ultima)));
      try {
        const respuesta = await this.fetcher(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: new URLSearchParams({
            Connection: 'ADO_PROD',
            Product: 'Argos',
            UniqueId: JSON.stringify({ DataBlock: { Id: id, SQLName: sql } }),
            JSONData: JSON.stringify({ Variables: variables }),
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!respuesta.ok) {
          throw new ErrorArgos(
            `Argos respondió HTTP ${respuesta.status} (${sql})`,
            [429, 502, 503].includes(respuesta.status),
          );
        }
        let cuerpo: unknown;
        try {
          cuerpo = await respuesta.json();
        } catch {
          throw new ErrorArgos('El proxy Argos no devolvió JSON válido');
        }
        return transformarRespuesta(cuerpo);
      } catch (error) {
        // Errores de red y tiempos de espera también se reintentan.
        const reintentable = error instanceof ErrorArgos ? error.reintentable : true;
        if (!reintentable || intento >= reintentos) {
          throw error;
        }
        await esperar(2 ** intento * 1000);
      } finally {
        this.ultima = Date.now();
      }
    }
  }
}
