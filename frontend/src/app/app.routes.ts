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
  { path: '**', redirectTo: '' },
];
