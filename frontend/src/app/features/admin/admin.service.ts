import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  type AsignaturaAdmin,
  AsignaturaAdminSchema,
  type AsignaturaEdicion,
  type AsignaturaEntrada,
  type CoordinadorAdmin,
  CoordinadorAdminSchema,
  type CoordinadorEntrada,
  ListaAsignaturasAdminSchema,
  ListaCoordinadoresAdminSchema,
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

  /** Asignaturas con su coordinador/a (id, nombre y correo). */
  listarAsignaturas(): Observable<AsignaturaAdmin[]> {
    return this.http
      .get<unknown>(`${this.apiUrl}/admin/asignaturas`)
      .pipe(map((respuesta) => ListaAsignaturasAdminSchema.parse(respuesta)));
  }

  crearAsignatura(asignatura: AsignaturaEntrada): Observable<AsignaturaAdmin> {
    return this.http
      .post<unknown>(`${this.apiUrl}/admin/asignaturas`, asignatura)
      .pipe(map((respuesta) => AsignaturaAdminSchema.parse(respuesta)));
  }

  actualizarAsignatura(nrc: string, cambios: AsignaturaEdicion): Observable<AsignaturaAdmin> {
    return this.http
      .put<unknown>(`${this.apiUrl}/admin/asignaturas/${nrc}`, cambios)
      .pipe(map((respuesta) => AsignaturaAdminSchema.parse(respuesta)));
  }

  eliminarAsignatura(nrc: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/admin/asignaturas/${nrc}`);
  }

  /** Coordinadores/as con cuántas asignaturas tiene cada uno/a. */
  listarCoordinadores(): Observable<CoordinadorAdmin[]> {
    return this.http
      .get<unknown>(`${this.apiUrl}/admin/coordinadores`)
      .pipe(map((respuesta) => ListaCoordinadoresAdminSchema.parse(respuesta)));
  }

  crearCoordinador(coordinador: CoordinadorEntrada): Observable<CoordinadorAdmin> {
    return this.http
      .post<unknown>(`${this.apiUrl}/admin/coordinadores`, coordinador)
      .pipe(map((respuesta) => CoordinadorAdminSchema.parse(respuesta)));
  }

  actualizarCoordinador(id: string, cambios: CoordinadorEntrada): Observable<CoordinadorAdmin> {
    return this.http
      .put<unknown>(`${this.apiUrl}/admin/coordinadores/${id}`, cambios)
      .pipe(map((respuesta) => CoordinadorAdminSchema.parse(respuesta)));
  }

  eliminarCoordinador(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/admin/coordinadores/${id}`);
  }

  /** Envía ya los avisos pendientes de licencias que empezaron (sin esperar las 08:00). */
  enviarAvisos(): Observable<{ correos: number; asignaturas: number }> {
    return this.http.post<{ correos: number; asignaturas: number }>(
      `${this.apiUrl}/admin/notificaciones/enviar`,
      {},
    );
  }
}
