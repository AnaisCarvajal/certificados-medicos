import { Injectable, computed, signal } from '@angular/core';
import type { SesionAdmin } from '@shared';

const CLAVE = 'justificaciones.adminSesion';

/**
 * Sesión del panel en este navegador: el token que entrega el inicio de sesión, el usuario y su vencimiento.
 * Se guarda en sessionStorage: dura mientras la pestaña esté abierta y no queda guardada al cerrarla.
 * Al vencer se cierra sola (el backend también rechaza un token vencido).
 */
@Injectable({ providedIn: 'root' })
export class AdminSesion {
  private readonly actual = signal<SesionAdmin | null>(leer());
  private temporizador?: ReturnType<typeof setTimeout>;

  readonly token = computed(() => this.actual()?.token ?? null);
  readonly usuario = computed(() => this.actual()?.usuario ?? null);
  /** Por qué se cerró la sesión (p. ej. venció); lo muestra la pantalla de ingreso. */
  readonly motivoSalida = signal<string | null>(null);

  constructor() {
    this.programarVencimiento();
  }

  guardar(sesion: SesionAdmin): void {
    this.motivoSalida.set(null);
    this.actual.set(sesion);
    try {
      sessionStorage.setItem(CLAVE, JSON.stringify(sesion));
    } catch {
      // Navegación privada sin almacenamiento: la sesión vive solo en memoria.
    }
    this.programarVencimiento();
  }

  /** El backend rechazó la sesión (403) o venció: se cierra y se pide iniciar sesión de nuevo. */
  vencer(mensaje = 'Tu sesión venció. Vuelve a iniciar sesión.'): void {
    this.salir();
    this.motivoSalida.set(mensaje);
  }

  salir(): void {
    clearTimeout(this.temporizador);
    this.motivoSalida.set(null);
    this.actual.set(null);
    try {
      sessionStorage.removeItem(CLAVE);
    } catch {
      // sin almacenamiento disponible
    }
  }

  private programarVencimiento(): void {
    clearTimeout(this.temporizador);
    const expira = this.actual()?.expira;
    if (expira) {
      // setTimeout acepta hasta ~24 días; una sesión dura horas.
      this.temporizador = setTimeout(() => this.vencer(), Math.max(0, expira - Date.now()));
    }
  }
}

function leer(): SesionAdmin | null {
  try {
    const sesion = JSON.parse(sessionStorage.getItem(CLAVE) ?? 'null') as SesionAdmin | null;
    return sesion && sesion.expira > Date.now() ? sesion : null;
  } catch {
    return null;
  }
}
