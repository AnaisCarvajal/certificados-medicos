import { Injectable, signal } from '@angular/core';

const CLAVE = 'justificaciones.adminToken';

/**
 * Token de administración de la sesión actual del navegador.
 * Se guarda en sessionStorage: dura mientras la pestaña esté abierta y no queda guardado al cerrarla.
 */
@Injectable({ providedIn: 'root' })
export class AdminSesion {
  readonly token = signal<string | null>(leer());

  guardar(token: string): void {
    this.token.set(token);
    try {
      sessionStorage.setItem(CLAVE, token);
    } catch {
      // Navegación privada sin almacenamiento: el token vive solo en memoria.
    }
  }

  salir(): void {
    this.token.set(null);
    try {
      sessionStorage.removeItem(CLAVE);
    } catch {
      // sin almacenamiento disponible
    }
  }
}

function leer(): string | null {
  try {
    return sessionStorage.getItem(CLAVE);
  } catch {
    return null;
  }
}
