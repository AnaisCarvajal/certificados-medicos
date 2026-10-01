import { BadRequestException, PipeTransform } from '@nestjs/common';
import { erroresPorCampo } from '../contrato';

/** Cualquier schema Zod (tipado estructural para no acoplarse a una copia concreta de zod). */
interface SchemaZod<T> {
  safeParse(
    valor: unknown,
  ):
    | { success: true; data: T }
    | { success: false; error: Parameters<typeof erroresPorCampo>[0] };
}

/** Valida el body con un schema del contrato y responde 400 `{ message, errores }` si falla. */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: SchemaZod<T>) {}

  transform(valor: unknown): T {
    const resultado = this.schema.safeParse(valor);
    if (!resultado.success) {
      throw new BadRequestException({
        message: 'Revisa los datos del formulario',
        errores: erroresPorCampo(resultado.error),
      });
    }
    return resultado.data;
  }
}
