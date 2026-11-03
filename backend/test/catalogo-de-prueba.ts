import { AsignaturasService } from '../src/asignaturas/asignaturas.service';
import {
  MemoriaCatalogoRepositorio,
  normalizarCatalogo,
} from '../src/asignaturas/catalogo.repositorio';
import { BdFuenteAsignaturas } from '../src/asignaturas/fuente-asignaturas';
import type { Configuracion } from '../src/config/configuracion';
import type { AsignaturaCatalogo } from '../src/contrato';

export const CARRERAS_DE_PRUEBA = [
  { codigo: 'ENF', nombre: 'Enfermería' },
  { codigo: 'KIN', nombre: 'Kinesiología' },
  { codigo: 'NUT', nombre: 'Nutrición' },
];

/** Catálogo en memoria (carreras + coordinadores + asignaturas) armado desde una lista "plana", para los tests. */
export function catalogoDePrueba(planas: AsignaturaCatalogo[] = []) {
  const repositorio = new MemoriaCatalogoRepositorio(() =>
    Promise.resolve(normalizarCatalogo(CARRERAS_DE_PRUEBA, planas)),
  );
  const config = { asignaturas: { fuente: 'bd' } } as Configuracion;
  return {
    repositorio,
    servicio: new AsignaturasService(config, new BdFuenteAsignaturas(repositorio), repositorio),
  };
}
