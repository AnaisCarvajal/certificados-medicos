import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { type Carrera, ListaCarrerasSchema } from '@shared';
import { Observable, map, of, tap } from 'rxjs';
import { API_URL } from './api-url';

/**
 * Carreras desde la BD (`GET /api/carreras`). Se piden una vez y se comparten entre el formulario y el panel.
 */
@Injectable({ providedIn: 'root' })
export class CarrerasService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);

  readonly lista = signal<Carrera[]>([]);

  /** Las pide si todavía no están (si una petición anterior falló, vuelve a intentarlo). */
  cargar(): Observable<Carrera[]> {
    if (this.lista().length) {
      return of(this.lista());
    }
    return this.http.get<unknown>(`${this.apiUrl}/carreras`).pipe(
      map((respuesta) => ListaCarrerasSchema.parse(respuesta)),
      tap((carreras) => this.lista.set(carreras)),
    );
  }

  /** "ENF" → "Enfermería". Mientras no carguen (o si ya no existe), el código. */
  nombre(codigo: string): string {
    return this.lista().find((c) => c.codigo === codigo)?.nombre ?? codigo;
  }
}
