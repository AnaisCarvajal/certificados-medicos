import { AsignaturasService } from '../src/asignaturas/asignaturas.service';
import {
  MemoriaCatalogoRepositorio,
  normalizarCatalogo,
} from '../src/asignaturas/catalogo.repositorio';
import type { AsignaturaPlana } from '../src/contrato';

export const CARRERAS_DE_PRUEBA = [
  { codigo: 'ENF', nombre: 'Enfermería', codigoBanner: '8516' },
  { codigo: 'KIN', nombre: 'Kinesiología', codigoBanner: '8906' },
  { codigo: 'NUT', nombre: 'Nutrición', codigoBanner: '8526' },
];

/** Catálogo en memoria (carreras + coordinadores + asignaturas) armado desde una lista "plana", para los tests. */
export function catalogoDePrueba(planas: AsignaturaPlana[] = []) {
  const repositorio = new MemoriaCatalogoRepositorio(() =>
    Promise.resolve(normalizarCatalogo(CARRERAS_DE_PRUEBA, planas)),
  );
  return { repositorio, servicio: new AsignaturasService(repositorio) };
}
