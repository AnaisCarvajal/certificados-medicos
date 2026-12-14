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
  type CambioClave,
  type InicioSesion,
  type SesionAdmin,
  SesionAdminSchema,
  type ResumenSincronizacion,
  ResumenSincronizacionSchema,
  type Revision,
} from '@shared';
import { Observable, map } from 'rxjs';
import { API_URL } from '../../core/api-url';

/** Llamadas del panel. El header `x-admin-token` lo agrega `adminTokenInterceptor`. */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);

  /** Inicio de sesión del panel: devuelve el token que se envía después en cada petición. */
  iniciarSesion(datos: InicioSesion): Observable<SesionAdmin> {
    return this.http
      .post<unknown>(`${this.apiUrl}/admin/sesion`, datos)
      .pipe(map((respuesta) => SesionAdminSchema.parse(respuesta)));
  }

  /** Cambia la contraseña del panel; devuelve la sesión nueva (las anteriores dejan de valer). */
  cambiarClave(datos: CambioClave): Observable<SesionAdmin> {
    return this.http
      .put<unknown>(`${this.apiUrl}/admin/sesion/clave`, datos)
      .pipe(map((respuesta) => SesionAdminSchema.parse(respuesta)));
  }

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

  actualizarAsignatura(codigo: string, cambios: AsignaturaEdicion): Observable<AsignaturaAdmin> {
    return this.http
      .put<unknown>(`${this.apiUrl}/admin/asignaturas/${codigo}`, cambios)
      .pipe(map((respuesta) => AsignaturaAdminSchema.parse(respuesta)));
  }

  eliminarAsignatura(codigo: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/admin/asignaturas/${codigo}`);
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

  /** ¿El backend tiene acceso a Banner (ARGOS_PROXY_URL y token)? */
  estadoBanner(): Observable<{ configurado: boolean }> {
    return this.http.get<{ configurado: boolean }>(`${this.apiUrl}/admin/banner`);
  }

  /** Trae de Banner la malla de cada carrera (puede tardar un minuto). */
  sincronizarBanner(): Observable<ResumenSincronizacion> {
    return this.http
      .post<unknown>(`${this.apiUrl}/admin/banner/sincronizar`, {})
      .pipe(map((respuesta) => ResumenSincronizacionSchema.parse(respuesta)));
  }

  /** Envía ya los avisos pendientes de licencias que empezaron (sin esperar las 08:00). */
  enviarAvisos(): Observable<{ correos: number; asignaturas: number; sinCoordinador: number }> {
    return this.http.post<{ correos: number; asignaturas: number; sinCoordinador: number }>(
      `${this.apiUrl}/admin/notificaciones/enviar`,
      {},
    );
  }
}
