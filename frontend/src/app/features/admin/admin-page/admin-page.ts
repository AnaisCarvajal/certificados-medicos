import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { CambioClaveSchema, ErrorValidacionSchema, InicioSesionSchema, erroresPorCampo } from '@shared';
import { finalize } from 'rxjs';
import { AdminSesion } from '../../../core/admin-sesion';
import { AdminPendientes } from '../admin-pendientes';
import { AdminService } from '../admin.service';

/**
 * Contenedor del panel (/admin): pide usuario y contraseña y, con sesión, muestra la barra superior y la sección
 * de la URL (/admin/justificaciones, /admin/asignaturas o /admin/coordinadores, ver app.routes.ts).
 */
@Component({
  selector: 'app-admin-page',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './admin-page.html',
  styleUrls: ['../admin-comun.scss', './admin-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminPage {
  private readonly admin = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly sesion = inject(AdminSesion);
  protected readonly pendientes = inject(AdminPendientes);

  protected readonly entrando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly errores = signal<Record<string, string>>({});
  protected readonly verClave = signal(false);

  /** Modal "Cambiar contraseña". */
  private readonly dialogoClave = viewChild<ElementRef<HTMLDialogElement>>('dialogoClave');
  protected readonly cambiando = signal(false);
  protected readonly erroresClave = signal<Record<string, string>>({});
  protected readonly errorClave = signal<string | null>(null);
  protected readonly aviso = signal<string | null>(null);

  constructor() {
    // Al entrar (o al volver con la pestaña ya autenticada) se carga el número de la barra.
    effect(() => {
      if (this.sesion.token()) {
        this.pendientes.actualizar();
      }
    });
  }

  protected entrar(usuario: string, clave: string): void {
    this.error.set(null);
    const datos = InicioSesionSchema.safeParse({ usuario, clave });
    if (!datos.success) {
      this.errores.set(erroresPorCampo(datos.error));
      return;
    }
    this.errores.set({});
    this.entrando.set(true);
    this.admin
      .iniciarSesion(datos.data)
      .pipe(
        finalize(() => this.entrando.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (sesion) => this.sesion.guardar(sesion),
        error: (error: unknown) => {
          const mensaje =
            error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
              ? error.error.message
              : null;
          if (error instanceof HttpErrorResponse && [401, 429, 503].includes(error.status) && mensaje) {
            this.error.set(mensaje);
          } else {
            this.error.set('No pudimos conectar con el servidor. Inténtalo de nuevo.');
          }
        },
      });
  }

  protected abrirCambioClave(): void {
    this.erroresClave.set({});
    this.errorClave.set(null);
    this.aviso.set(null);
    const dialogo = this.dialogoClave()?.nativeElement;
    dialogo?.querySelector('form')?.reset();
    dialogo?.showModal();
    setTimeout(() => dialogo?.querySelector<HTMLInputElement>('input')?.focus());
  }

  protected cerrarCambioClave(): void {
    this.dialogoClave()?.nativeElement.close();
  }

  protected cambiarClave(claveActual: string, claveNueva: string, repetida: string): void {
    this.errorClave.set(null);
    const datos = CambioClaveSchema.safeParse({ claveActual, claveNueva });
    const errores = datos.success ? {} : erroresPorCampo(datos.error);
    if (!errores['claveNueva'] && claveNueva !== repetida) {
      errores['repetida'] = 'Las contraseñas no coinciden';
    }
    this.erroresClave.set(errores);
    if (!datos.success || Object.keys(errores).length) {
      return;
    }
    this.cambiando.set(true);
    this.admin
      .cambiarClave(datos.data)
      .pipe(
        finalize(() => this.cambiando.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        // La sesión de quien la cambió sigue; las demás (en otros equipos) se cerraron.
        next: (sesion) => {
          this.sesion.guardar(sesion);
          this.cerrarCambioClave();
          this.aviso.set(
            'Contraseña cambiada. Se cerraron las sesiones abiertas en otros equipos: desde ahora solo entra quien tenga la nueva.',
          );
        },
        error: (error: unknown) => {
          if (error instanceof HttpErrorResponse && error.status === 403) {
            this.cerrarCambioClave();
            this.sesion.vencer();
            return;
          }
          const cuerpo =
            error instanceof HttpErrorResponse ? ErrorValidacionSchema.safeParse(error.error) : null;
          if (cuerpo?.success && Object.keys(cuerpo.data.errores).length) {
            this.erroresClave.set(cuerpo.data.errores);
          } else if (error instanceof HttpErrorResponse && error.status === 429) {
            this.errorClave.set(String(error.error?.message ?? 'Demasiados intentos. Espera unos minutos.'));
          } else {
            this.errorClave.set('No pudimos cambiar la contraseña. Inténtalo de nuevo.');
          }
        },
      });
  }

  protected salir(): void {
    this.sesion.salir();
    this.pendientes.cantidad.set(0);
  }
}
