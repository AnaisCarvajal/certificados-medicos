import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  type AsignaturaCatalogo,
  AsignaturaCatalogoSchema,
  type AsignaturaEdicion,
  CatalogoAsignaturasSchema,
  CONFIRMACION_BORRAR_TODO,
  type Estado,
  ListaResumenSchema,
  type ResumenJustificacion,
  ResumenJustificacionSchema,
  type Revision,
} from '@shared';
import { Observable, map } from 'rxjs';
import { API_URL } from '../../core/api-url';

/** Llamadas del panel. El header `x-admin-token` lo agrega `adminTokenInterceptor`. */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);

  listar(estado?: Estado): Observable<ResumenJustificacion[]> {
    return this.http
      .get<unknown>(`${this.apiUrl}/admin/panel/justificaciones`, {
        params: estado ? { estado } : {},
      })
      .pipe(map((respuesta) => ListaResumenSchema.parse(respuesta)));
  }

  /** PDF en revisión. Se pide como Blob porque un <iframe src> no puede enviar el header del token. */
  documento(id: string): Observable<Blob> {
    return this.http.get(`${this.apiUrl}/admin/justificaciones/${id}/documento`, {
      responseType: 'blob',
    });
  }

  revisar(id: string, revision: Revision): Observable<ResumenJustificacion> {
    return this.http
      .patch<unknown>(`${this.apiUrl}/admin/panel/justificaciones/${id}/revision`, revision)
      .pipe(map((respuesta) => ResumenJustificacionSchema.parse(respuesta)));
  }

  eliminar(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/admin/panel/justificaciones/${id}`);
  }

  borrarTodo(): Observable<{ eliminadas: number }> {
    return this.http.post<{ eliminadas: number }>(`${this.apiUrl}/admin/panel/borrar-todo`, {
      confirmacion: CONFIRMACION_BORRAR_TODO,
    });
  }

  /** Catálogo de asignaturas (con el correo del coordinador/a). */
  listarAsignaturas(): Observable<AsignaturaCatalogo[]> {
    return this.http
      .get<unknown>(`${this.apiUrl}/admin/asignaturas`)
      .pipe(map((respuesta) => CatalogoAsignaturasSchema.parse(respuesta)));
  }

  crearAsignatura(asignatura: AsignaturaCatalogo): Observable<AsignaturaCatalogo> {
    return this.http
      .post<unknown>(`${this.apiUrl}/admin/asignaturas`, asignatura)
      .pipe(map((respuesta) => AsignaturaCatalogoSchema.parse(respuesta)));
  }

  actualizarAsignatura(nrc: string, cambios: AsignaturaEdicion): Observable<AsignaturaCatalogo> {
    return this.http
      .put<unknown>(`${this.apiUrl}/admin/asignaturas/${nrc}`, cambios)
      .pipe(map((respuesta) => AsignaturaCatalogoSchema.parse(respuesta)));
  }

  eliminarAsignatura(nrc: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/admin/asignaturas/${nrc}`);
  }

  /** Envía ya los avisos pendientes de licencias que empezaron (sin esperar las 08:00). */
  enviarAvisos(): Observable<{ correos: number; asignaturas: number }> {
    return this.http.post<{ correos: number; asignaturas: number }>(
      `${this.apiUrl}/admin/notificaciones/enviar`,
      {},
    );
  }
}
