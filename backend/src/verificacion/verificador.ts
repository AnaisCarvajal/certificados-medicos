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
 * ¿El certificado indica EXACTAMENTE la licencia [desde, hasta] que ingresó el estudiante?
 * Debe coincidir: un día exacto, un rango "fecha + N días de reposo", o dos fechas cercanas (≤ 31 días)
 * "desde … hasta …". No basta con que la cubra: si el certificado dice hasta el 11 y el estudiante pone
 * hasta el 9, las fechas no coinciden y se le pide corregirlas.
 */
export function fechasCoinciden(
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
  return intervalos.some(([inicio, fin]) => inicio === desde && fin === hasta);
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
    fechas: fechasCoinciden(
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
        ? `Las fechas del certificado (${fechasEncontradas.map(formatearFecha).join(', ')}) no coinciden con la licencia que ingresaste (${rango}). Ingresa el primer y el último día tal como aparecen en el certificado.`
        : `El certificado no indica las fechas de la licencia que ingresaste (${rango}).`,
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
  /**
   * Qué hacer con los casos DUDOSOS (todos los que pasan el filtro ya van a revisión manual):
   * true: también se aceptan y quedan EN_REVISION, con notas internas para quien revisa.
   * false (hoy): se RECHAZAN diciendo por qué, y el estudiante puede corregir y volver a enviar.
   */
  revisionManual: boolean;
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

/** Lo que ve el estudiante cuando su certificado pasa la verificación automática: queda para revisión manual. */
export const MENSAJE_REVISION =
  'Recibimos tu certificado y quedó en revisión. Una persona lo revisará y, si se aprueba, avisaremos a la coordinación de cada asignatura.';

/** Motivos de rechazo cuando no hay revisión manual (`revisionManual: false`). Se le muestran al estudiante. */
export const MENSAJES_RECHAZO = {
  ilegible:
    'No pudimos leer tu certificado. Sube el PDF original o una foto nítida, completa, bien iluminada y sin reflejos.',
  rutDistinto:
    'El certificado indica un RUT distinto al que ingresaste. Revisa que tu RUT esté bien escrito.',
  fotoPocoClara:
    'Si subiste una foto o un escaneo, intenta con una imagen más nítida o con el PDF original.',
  documentoRepetido:
    'Este mismo archivo ya fue presentado con otro RUT. Cada estudiante debe subir su propio certificado.',
} as const;

/**
 * Alertas para quien revisa en /admin ("notas internas"). Solo aparecen cuando un caso DUDOSO pasa a revisión
 * (REVISION_MANUAL=true; con false esos casos se rechazan al enviarse y no se guardan).
 * En lenguaje simple: quien revisa no tiene por qué saber qué es el OCR ni la "confianza" de la lectura.
 * Nunca incluyen el nombre del profesional ni el RUT encontrado en el documento.
 */
export const NOTAS_REVISION = {
  ilegible:
    'No se pudo leer bien el documento (foto borrosa o escaneo de mala calidad). Revisa los datos a mano.',
  lecturaDudosa:
    'La foto no se leyó del todo bien, así que lo siguiente puede ser un error de lectura. Verifícalo a mano:',
  faltantes: {
    documentoMedico: 'El documento no parece un certificado médico.',
    nombreAlumno: 'No se encontró el nombre del estudiante en el documento.',
    profesional: 'No se encontró el nombre del profesional en el documento.',
    fechas: 'Las fechas del documento no coinciden con las de la licencia ingresada.',
  } satisfies Partial<Record<Criterio, string>> as Partial<Record<Criterio, string>>,
  rutDistinto:
    'El documento tiene un RUT distinto al del estudiante. Puede ser el del médico: verifica a quién pertenece.',
  documentoRepetido: (folios: string[]) =>
    `Este mismo archivo lo presentó otro estudiante (folio ${folios.join(', ')}). Puede ser un certificado reutilizado.`,
};

/**
 * Veredicto de la verificación automática. APROBADA aquí significa "pasó el filtro": el servicio la guarda
 * igual EN_REVISION, porque el OCR no distingue un certificado real de un texto escrito con los mismos datos.
 *
 * Regla (con `revisionManual: true`; si es false, cada EN_REVISION se vuelve RECHAZADA con su motivo):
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
  const revision = {
    estado: 'EN_REVISION' as const,
    legible,
    observaciones: [MENSAJE_REVISION],
  };
  const rechazo = (...observaciones: string[]) => ({
    estado: 'RECHAZADA' as const,
    legible,
    observaciones,
  });

  if (!legible) {
    return umbrales.revisionManual
      ? revision
      : rechazo(MENSAJES_RECHAZO.ilegible);
  }
  const cumple = CRITERIOS_OBLIGATORIOS.every(
    (criterio) => resultado.criterios[criterio],
  );
  if (cumple && !resultado.rutDistinto) {
    return { estado: 'APROBADA', legible, observaciones: [] };
  }
  if (umbrales.revisionManual) {
    if (cumple) {
      return revision; // todo coincide, pero el certificado trae otro RUT
    }
    if (
      lectura.metodo === 'ocr' &&
      lectura.confianza < umbrales.confianzaParaRechazar
    ) {
      return revision; // el OCR pudo equivocarse: mejor que lo vea una persona
    }
    return rechazo(...resultado.faltantes);
  }
  // Sin revisión manual: se rechaza explicando TODO lo que falta, para corregir de una vez.
  const motivos = [...resultado.faltantes];
  if (resultado.rutDistinto) {
    motivos.push(MENSAJES_RECHAZO.rutDistinto);
  }
  if (
    lectura.metodo === 'ocr' &&
    lectura.confianza < umbrales.confianzaParaRechazar
  ) {
    motivos.push(MENSAJES_RECHAZO.fotoPocoClara);
  }
  return rechazo(...motivos);
}
