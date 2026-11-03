import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AdminSesion } from '../../../core/admin-sesion';
import { AdminPendientes } from '../admin-pendientes';

/**
 * Contenedor del panel (/admin): pide el token y, con sesión, muestra la barra superior y la sección
 * de la URL (/admin/justificaciones o /admin/asignaturas, ver app.routes.ts).
 */
@Component({
  selector: 'app-admin-page',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './admin-page.html',
  styleUrls: ['../admin-comun.scss', './admin-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminPage {
  protected readonly sesion = inject(AdminSesion);
  protected readonly pendientes = inject(AdminPendientes);

  constructor() {
    // Al entrar (o al volver con la pestaña ya autenticada) se carga el número de la barra.
    effect(() => {
      if (this.sesion.token()) {
        this.pendientes.actualizar();
      }
    });
  }

  protected entrar(token: string): void {
    if (token.trim()) {
      this.sesion.guardar(token.trim());
    }
  }

  protected salir(): void {
    this.sesion.salir();
    this.pendientes.cantidad.set(0);
  }
}
