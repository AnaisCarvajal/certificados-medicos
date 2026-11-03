import { Injectable, inject, signal } from '@angular/core';
import { AdminService } from './admin.service';

/**
 * Cuántas justificaciones esperan revisión: el número junto a "Justificaciones" en la barra del panel.
 * Lo carga el contenedor al entrar y lo mantiene al día la sección Justificaciones al cambiar su lista.
 */
@Injectable({ providedIn: 'root' })
export class AdminPendientes {
  private readonly admin = inject(AdminService);

  readonly cantidad = signal(0);

  actualizar(): void {
    this.admin.listar('EN_REVISION').subscribe({
      next: (lista) => this.cantidad.set(lista.length),
      error: () => {
        // Solo es un indicador: si falla, la sección Justificaciones muestra el error al abrirla.
      },
    });
  }
}
