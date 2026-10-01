/**
 * Configuración del frontend.
 * - En local, `/api` pasa por `proxy.conf.json` hacia el backend en http://localhost:3000.
 * - Al desplegar con el backend en otro dominio, cambia `apiUrl` (p. ej. 'https://api.midominio.cl/api')
 *   y agrega ese dominio del frontend a CORS_ORIGIN en el .env del backend.
 */
export const environment = {
  apiUrl: '/api',
};
