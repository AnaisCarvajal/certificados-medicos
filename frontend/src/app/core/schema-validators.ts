import { ValidatorFn } from '@angular/forms';

/** Cualquier schema Zod del contrato compartido (tipado estructural: el frontend no importa zod directamente). */
export interface SchemaValidable {
  safeParse(
    valor: unknown,
  ): { success: true } | { success: false; error: { issues: readonly { message: string }[] } };
}

/**
 * Convierte un schema del contrato en un validador de Angular.
 * El error queda como `{ schema: 'mensaje' }`, con el mismo texto que devolvería el backend.
 */
export function validadorSchema(schema: SchemaValidable): ValidatorFn {
  return (control) => {
    const resultado = schema.safeParse(control.value);
    return resultado.success
      ? null
      : { schema: resultado.error.issues[0]?.message ?? 'Valor inválido' };
  };
}
