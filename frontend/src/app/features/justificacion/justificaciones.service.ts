import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  DOCUMENTO,
  type JustificacionDatos,
  ListaAsignaturasSchema,
  ResultadoJustificacionSchema,
  type Asignatura,
  type ResultadoJustificacion,
} from '@shared';
import { Observable, map } from 'rxjs';
import { API_URL } from '../../core/api-url';

@Injectable({ providedIn: 'root' })
export class JustificacionesService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);

  /** Asignaturas para el desplegable. La respuesta se valida con el schema del contrato. */
  asignaturas(): Observable<Asignatura[]> {
    return this.http
      .get<unknown>(`${this.apiUrl}/asignaturas`)
      .pipe(map((respuesta) => ListaAsignaturasSchema.parse(respuesta)));
  }

  /** Envía los datos ya validados/normalizados por `JustificacionSchema` y el certificado en PDF. */
  enviar(datos: JustificacionDatos, documento: File): Observable<ResultadoJustificacion> {
    const formulario = new FormData();
    for (const [campo, valor] of Object.entries(datos)) {
      if (valor !== undefined && valor !== '') {
        formulario.append(campo, String(valor));
      }
    }
    formulario.append(DOCUMENTO.campo, documento, documento.name);
    return this.http
      .post<unknown>(`${this.apiUrl}/justificaciones`, formulario)
      .pipe(map((respuesta) => ResultadoJustificacionSchema.parse(respuesta)));
  }
}
