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
    // Cada sección tiene su URL: se puede recargar, volver atrás o guardar el enlace.
    path: 'admin',
    loadComponent: () => import('./features/admin/admin-page/admin-page').then((m) => m.AdminPage),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'justificaciones' },
      {
        path: 'justificaciones',
        title: 'Justificaciones · Administración',
        loadComponent: () =>
          import('./features/admin/admin-justificaciones/admin-justificaciones').then(
            (m) => m.AdminJustificaciones,
          ),
      },
      {
        path: 'coordinadores',
        title: 'Coordinadores · Administración',
        loadComponent: () =>
          import('./features/admin/admin-coordinadores/admin-coordinadores').then(
            (m) => m.AdminCoordinadores,
          ),
      },
      {
        path: 'asignaturas',
        title: 'Asignaturas · Administración',
        loadComponent: () =>
          import('./features/admin/admin-asignaturas/admin-asignaturas').then(
            (m) => m.AdminAsignaturas,
          ),
      },
      { path: '**', redirectTo: 'justificaciones' },
    ],
  },
  { path: '**', redirectTo: '' },
];
