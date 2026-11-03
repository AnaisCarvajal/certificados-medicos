import { Injectable, signal } from '@angular/core';

const CLAVE = 'justificaciones.adminToken';

/**
 * Token de administración de la sesión actual del navegador.
 * Se guarda en sessionStorage: dura mientras la pestaña esté abierta y no queda guardado al cerrarla.
 */
@Injectable({ providedIn: 'root' })
export class AdminSesion {
  readonly token = signal<string | null>(leer());
  /** Por qué se cerró la sesión (p. ej. token inválido); lo muestra la pantalla de ingreso. */
  readonly motivoSalida = signal<string | null>(null);

  guardar(token: string): void {
    this.motivoSalida.set(null);
    this.token.set(token);
    try {
      sessionStorage.setItem(CLAVE, token);
    } catch {
      // Navegación privada sin almacenamiento: el token vive solo en memoria.
    }
  }

  /** El backend rechazó el token (403): se cierra la sesión y se pide de nuevo. */
  vencer(): void {
    this.salir();
    this.motivoSalida.set('Token inválido o vencido. Vuelve a ingresarlo.');
  }

  salir(): void {
    this.motivoSalida.set(null);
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
