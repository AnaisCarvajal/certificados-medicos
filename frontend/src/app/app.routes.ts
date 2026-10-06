import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    title: 'Justificación Inasistencias',
    loadComponent: () =>
      import('./features/justificacion/justificacion-page/justificacion-page').then(
        (m) => m.JustificacionPage,
      ),
  },
  {
    // Panel interno: no tiene enlace desde el formulario y sin el token no muestra nada.
    path: 'admin',
    title: 'Administración · Justificaciones',
    loadComponent: () => import('./features/admin/admin-page/admin-page').then((m) => m.AdminPage),
  },
  { path: '**', redirectTo: '' },
];
