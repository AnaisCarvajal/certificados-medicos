import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AdminSesion } from './admin-sesion';
import { adminTokenInterceptor } from './admin-token.interceptor';

describe('adminTokenInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([adminTokenInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    TestBed.inject(AdminSesion).guardar({ token: 'secreto', usuario: 'admin', expira: Date.now() + 3_600_000 });
  });

  afterEach(() => {
    TestBed.inject(AdminSesion).salir();
    backend.verify();
  });

  it('agrega el token solo a las rutas de administración', () => {
    http.get('/api/admin/panel/justificaciones').subscribe();
    http.get('/api/asignaturas').subscribe();

    const admin = backend.expectOne('/api/admin/panel/justificaciones');
    const publica = backend.expectOne('/api/asignaturas');
    expect(admin.request.headers.get('x-admin-token')).toBe('secreto');
    expect(publica.request.headers.has('x-admin-token')).toBe(false);
    admin.flush([]);
    publica.flush([]);
  });

  it('no agrega nada si no hay sesión', () => {
    TestBed.inject(AdminSesion).salir();
    http.get('/api/admin/panel/justificaciones').subscribe();
    const peticion = backend.expectOne('/api/admin/panel/justificaciones');
    expect(peticion.request.headers.has('x-admin-token')).toBe(false);
    peticion.flush([]);
  });
});
