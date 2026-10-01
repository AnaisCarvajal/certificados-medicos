import { InjectionToken } from '@angular/core';
import { environment } from '../../environments/environment';

/** URL base del backend. Se puede sobrescribir en `app.config.ts` con `{ provide: API_URL, useValue: '...' }`. */
export const API_URL = new InjectionToken<string>('API_URL', {
  providedIn: 'root',
  factory: () => environment.apiUrl,
});
