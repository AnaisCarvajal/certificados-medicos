import {
  type Criterio,
  type Estado,
  cuerpoRut,
  diasEntre,
  esRutValido,
  fechaIso,
  formatearFecha,
  normalizarRut,
  sumarDias,
} from '../contrato';
import { nombreAparece, normalizarTexto, palabras } from './texto';

/**
 * Verificación del certificado: funciones puras (sin I/O) para poder probarlas y ajustarlas fácilmente.
 * Reciben el texto ya extraído del PDF (por capa de texto u OCR) y los datos que ingresó el estudiante.
 */

export interface DatosAVerificar {
  nombreCompleto: string;
  rut: string;
  nombreProfesional: string;
  fechaDesde: string;
  fechaHasta?: string;
}

export interface ResultadoCriterios {
  criterios: Record<Criterio, boolean>;
  fechasEncontradas: string[];
  /** Mensajes para el estudiante sobre lo que no se encontró. */
  faltantes: string[];
  /**
   * El certificado trae al menos un RUT válido y NINGUNO es el del estudiante.
   * No se rechaza por esto (ese RUT puede ser el del profesional), pero tampoco se aprueba solo: va a revisión.
   */
  rutDistinto: boolean;
}

/**
 * Criterios que deben cumplirse para aprobar automáticamente. El RUT no es obligatorio (muchos certificados
 * no lo traen), pero si el certificado trae RUT y no es el del estudiante, `decidirEstado` lo manda a revisión.
 */
export const CRITERIOS_OBLIGATORIOS: readonly Criterio[] = [
  'nombreAlumno',
  'profesional',
  'fechas',
  'documentoMedico',
];

const MESES: Record<string, number> = {
  enero: 1,
  ene: 1,
  febrero: 2,
  feb: 2,
  marzo: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  mayo: 5,
  may: 5,
  junio: 6,
  jun: 6,
  julio: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  septiembre: 9,
  setiembre: 9,
  sept: 9,
  sep: 9,
  set: 9,
  octubre: 10,
  oct: 10,
  noviembre: 11,
  nov: 11,
  diciembre: 12,
  dic: 12,
};

const NUMEROS_EN_PALABRAS: Record<string, number> = {
  un: 1,
  uno: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  veinte: 20,
  treinta: 30,
};

const PALABRAS_MEDICAS = [
  'certificado',
  'certifica',
  'reposo',
  'licencia',
  'medico',
  'medica',
  'doctor',
  'doctora',
  'dr',
  'dra',
  'consulta',
  'paciente',
  'atencion',
  'clinica',
  'hospital',
  'cesfam',
  'consultorio',
  'urgencia',
  'diagnostico',
  'indicaciones',
  'policlinico',
  'salud',
  'centro',
  'profesional',
];

function anioCompleto(anio: number): number {
  return anio < 100 ? 2000 + anio : anio;
}

/** Encuentra fechas en el texto en los formatos habituales de certificados chilenos. */
export function extraerFechas(textoOriginal: string): string[] {
  const texto = normalizarTexto(textoOriginal);
  const fechas = new Set<string>();
  const agregar = (anio: number, mes: number, dia: number) => {
    const fecha = fechaIso(anioCompleto(anio), mes, dia);
    if (fecha) fechas.add(fecha);
  };

  // 10/09/2026 · 10-09-2026 · 10.09.26
  for (const m of texto.matchAll(
    /\b(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(\d{4}|\d{2})\b/g,
  )) {
    agregar(Number(m[3]), Number(m[2]), Number(m[1]));
  }
  // 2026-09-10 · 2026/09/10
  for (const m of texto.matchAll(/\b(\d{4})[/-](\d{1,2})[/-](\d{1,2})\b/g)) {
    agregar(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  // 10 de septiembre de 2026 · 10 sept. 2026 · 10-sep-2026
  const nombresMes = Object.keys(MESES)
    .sort((a, b) => b.length - a.length)
    .join('|');
  const conMes = new RegExp(
    `\\b(\\d{1,2})\\s*(?:de\\s+|[-/]\\s*)?(${nombresMes})\\.?\\s*(?:de(?:l)?\\s+|[-/]\\s*)?(\\d{4})\\b`,
    'g',
  );
  for (const m of texto.matchAll(conMes)) {
    agregar(Number(m[3]), MESES[m[2]], Number(m[1]));
  }
  return [...fechas].sort();
}

/** Días de reposo mencionados: "3 días", "tres (3) días", "por 5 dias". */
export function extraerDiasReposo(textoOriginal: string): number[] {
  const texto = normalizarTexto(textoOriginal);
  const dias = new Set<number>();
  for (const m of texto.matchAll(
    /\b(\d{1,2}|[a-z]+)\s*(?:\(\s*(?:\d{1,2}|[a-z]+)\s*\)\s*)?dias?\b/g,
  )) {
    const valor = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMEROS_EN_PALABRAS[m[1]];
    if (valor && valor > 0 && valor <= 60) dias.add(valor);
  }
  return [...dias];
}

/**
 * ¿Las fechas del certificado cubren la inasistencia [desde, hasta]?
 * Se aceptan: la fecha exacta, un rango "fecha + N días de reposo", o dos fechas cercanas (≤ 31 días) que lo encierran.
 */
export function fechasCubren(
  fechas: string[],
  diasReposo: number[],
  desde: string,
  hasta: string,
): boolean {
  const intervalos: Array<[string, string]> = fechas.map((f) => [f, f]);
  for (const inicio of fechas) {
    for (const dias of diasReposo) {
      intervalos.push([inicio, sumarDias(inicio, dias - 1)]);
    }
    for (const fin of fechas) {
      if (fin > inicio && diasEntre(inicio, fin) <= 31) {
        intervalos.push([inicio, fin]);
      }
    }
  }
  return intervalos.some(([inicio, fin]) => inicio <= desde && fin >= hasta);
}

/**
 * RUTs que aparecen en el texto ("12.345.678-5", "12345678-5", "7.654.321-K"), normalizados ("12345678-5").
 * Solo se cuentan los que tienen dígito verificador válido, para no confundir otros números (folios, teléfonos).
 * Exige el guion antes del dígito verificador: sin él, cualquier número largo podría parecer un RUT.
 */
export function extraerRuts(texto: string): string[] {
  const encontrados = new Set<string>();
  const patron =
    /(?<![\d.])(\d{1,2}(?:[.\s]?\d{3}){2})\s*[-‐–]\s*([\dkK])(?![\dkK])/g;
  for (const [, cuerpo, digito] of texto.matchAll(patron)) {
    const rut = `${cuerpo}-${digito}`;
    if (esRutValido(rut)) {
      encontrados.add(normalizarRut(rut));
    }
  }
  return [...encontrados];
}

export function rutAparece(rut: string, textoOriginal: string): boolean {
  const cuerpo = cuerpoRut(rut);
  // Une los dígitos separados por puntos o espacios: "12.345.678-5" → "12345678-5"
  const texto = textoOriginal.replace(/(\d)[.\s](?=\d)/g, '$1');
  return new RegExp(`(^|\\D)${cuerpo}(\\D|$)`).test(texto);
}

export function pareceDocumentoMedico(
  palabrasTexto: ReadonlySet<string>,
): boolean {
  return PALABRAS_MEDICAS.filter((p) => palabrasTexto.has(p)).length >= 2;
}

export function verificarCertificado(
  texto: string,
  datos: DatosAVerificar,
): ResultadoCriterios {
  const palabrasTexto = new Set(palabras(texto));
  const fechasEncontradas = extraerFechas(texto);
  const hasta = datos.fechaHasta ?? datos.fechaDesde;

  const criterios: Record<Criterio, boolean> = {
    nombreAlumno: nombreAparece(datos.nombreCompleto, palabrasTexto),
    rutAlumno: rutAparece(datos.rut, texto),
    profesional: nombreAparece(datos.nombreProfesional, palabrasTexto),
    fechas: fechasCubren(
      fechasEncontradas,
      extraerDiasReposo(texto),
      datos.fechaDesde,
      hasta,
    ),
    documentoMedico: pareceDocumentoMedico(palabrasTexto),
  };

  const rango =
    hasta === datos.fechaDesde
      ? `el ${formatearFecha(datos.fechaDesde)}`
      : `del ${formatearFecha(datos.fechaDesde)} al ${formatearFecha(hasta)}`;

  const faltantes: string[] = [];
  if (!criterios.documentoMedico) {
    faltantes.push('El documento no parece ser un certificado médico.');
  }
  if (!criterios.nombreAlumno) {
    faltantes.push(
      `El certificado no indica tu nombre (${datos.nombreCompleto}) o no coincide con el que ingresaste.`,
    );
  }
  if (!criterios.profesional) {
    faltantes.push(
      `El certificado no indica el nombre del profesional que ingresaste (${datos.nombreProfesional}).`,
    );
  }
  if (!criterios.fechas) {
    faltantes.push(
      fechasEncontradas.length
        ? `Las fechas del certificado (${fechasEncontradas.map(formatearFecha).join(', ')}) no cubren tu inasistencia ${rango}.`
        : `El certificado no indica fechas que cubran tu inasistencia ${rango}.`,
    );
  }
  const rutDistinto = !criterios.rutAlumno && extraerRuts(texto).length > 0;
  return { criterios, fechasEncontradas, faltantes, rutDistinto };
}

export interface Lectura {
  texto: string;
  metodo: 'texto' | 'ocr' | 'ninguno';
  confianza: number;
}

export interface UmbralesDecision {
  confianzaMinimaOcr: number;
  confianzaParaRechazar: number;
}

export function esLegible(
  lectura: Lectura,
  umbrales: UmbralesDecision,
): boolean {
  const letras = (normalizarTexto(lectura.texto).match(/[a-z]/g) ?? []).length;
  if (lectura.metodo === 'ninguno' || letras < 40) {
    return false;
  }
  return (
    lectura.metodo === 'texto' ||
    lectura.confianza >= umbrales.confianzaMinimaOcr
  );
}

export const MENSAJE_REVISION =
  'No pudimos validar tu certificado automáticamente. Quedó en revisión y una persona lo revisará.';

/**
 * Regla de decisión:
 *  - ilegible (foto borrosa, escaneo malo)                     → EN_REVISION
 *  - legible y cumple todo, pero el certificado trae otro RUT  → EN_REVISION (¿certificado de otra persona?)
 *  - legible y cumple todos los criterios obligatorios          → APROBADA
 *  - legible por OCR con confianza media y falta algo           → EN_REVISION (el OCR pudo equivocarse)
 *  - legible y falta algo                                       → RECHAZADA, indicando qué falta
 */
export function decidirEstado(
  lectura: Lectura,
  resultado: ResultadoCriterios,
  umbrales: UmbralesDecision,
): { estado: Estado; legible: boolean; observaciones: string[] } {
  const legible = esLegible(lectura, umbrales);
  if (!legible) {
    return {
      estado: 'EN_REVISION',
      legible,
      observaciones: [MENSAJE_REVISION],
    };
  }
  const cumple = CRITERIOS_OBLIGATORIOS.every(
    (criterio) => resultado.criterios[criterio],
  );
  if (cumple) {
    return resultado.rutDistinto
      ? { estado: 'EN_REVISION', legible, observaciones: [MENSAJE_REVISION] }
      : { estado: 'APROBADA', legible, observaciones: [] };
  }
  if (
    lectura.metodo === 'ocr' &&
    lectura.confianza < umbrales.confianzaParaRechazar
  ) {
    return {
      estado: 'EN_REVISION',
      legible,
      observaciones: [MENSAJE_REVISION],
    };
  }
  return { estado: 'RECHAZADA', legible, observaciones: resultado.faltantes };
}
