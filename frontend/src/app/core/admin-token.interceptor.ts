import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { AdminSesion } from './admin-sesion';

/**
 * Interceptor funcional: agrega el header `x-admin-token` SOLO a las peticiones de administración.
 * Así ningún servicio tiene que acordarse de ponerlo, y el formulario público nunca lo envía.
 */
export const adminTokenInterceptor: HttpInterceptorFn = (peticion, siguiente) => {
  const token = inject(AdminSesion).token();
  if (!token || !peticion.url.includes('/admin/')) {
    return siguiente(peticion);
  }
  return siguiente(peticion.clone({ setHeaders: { 'x-admin-token': token } }));
};
