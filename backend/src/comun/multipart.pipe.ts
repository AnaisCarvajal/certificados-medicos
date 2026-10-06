import { PipeTransform } from '@nestjs/common';

/**
 * En un formulario multipart todo llega como texto:
 *  - una lista con un solo elemento llega como string ("41210") y con varios como array (["41210", "41211"]);
 *  - una casilla marcada llega como "true".
 * Este pipe deja el body con los tipos que espera el contrato ANTES de validarlo con Zod.
 * Así el schema compartido no tiene que saber nada del transporte HTTP.
 */
export class MultipartPipe implements PipeTransform<unknown, unknown> {
  constructor(
    private readonly campos: {
      listas?: readonly string[];
      booleanos?: readonly string[];
    },
  ) {}

  transform(valor: unknown): unknown {
    if (!valor || typeof valor !== 'object') {
      return valor;
    }
    const body: Record<string, unknown> = { ...(valor as object) };
    for (const campo of this.campos.listas ?? []) {
      const actual = body[campo];
      if (typeof actual === 'string') {
        body[campo] = [actual];
      }
    }
    for (const campo of this.campos.booleanos ?? []) {
      const actual = body[campo];
      if (actual === 'true' || actual === 'false') {
        body[campo] = actual === 'true';
      }
    }
    return body;
  }
}
