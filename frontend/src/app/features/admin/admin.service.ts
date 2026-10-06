import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  CONFIRMACION_BORRAR_TODO,
  type Estado,
  ListaResumenSchema,
  type ResumenJustificacion,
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

  eliminar(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/admin/panel/justificaciones/${id}`);
  }

  borrarTodo(): Observable<{ eliminadas: number }> {
    return this.http.post<{ eliminadas: number }>(`${this.apiUrl}/admin/panel/borrar-todo`, {
      confirmacion: CONFIRMACION_BORRAR_TODO,
    });
  }

  /** Envía ya los avisos pendientes de licencias que empezaron (sin esperar las 08:00). */
  enviarAvisos(): Observable<{ correos: number; asignaturas: number }> {
    return this.http.post<{ correos: number; asignaturas: number }>(
      `${this.apiUrl}/admin/notificaciones/enviar`,
      {},
    );
  }
}
