import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  CONFIRMACION_BORRAR_TODO,
  type Estado,
  type ResumenJustificacion,
  formatearFecha,
  formatearRut,
  limpiarRut,
  nombreCarrera,
} from '@shared';
import { finalize } from 'rxjs';
import { AdminSesion } from '../../../core/admin-sesion';
import { AdminService } from '../admin.service';

type Filtro = Estado | 'TODAS';

const ETIQUETAS: Record<Estado, string> = {
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
  EN_REVISION: 'En revisión',
};

@Component({
  selector: 'app-admin-page',
  templateUrl: './admin-page.html',
  styleUrl: './admin-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminPage {
  private readonly admin = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly sesion = inject(AdminSesion);

  protected readonly etiquetas = ETIQUETAS;
  protected readonly confirmacionBorrarTodo = CONFIRMACION_BORRAR_TODO;

  protected readonly registros = signal<ResumenJustificacion[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Resultado de la última acción (se anuncia a lectores de pantalla). */
  protected readonly aviso = signal<string | null>(null);

  protected readonly filtro = signal<Filtro>('TODAS');
  protected readonly busqueda = signal('');
  protected readonly abierta = signal<string | null>(null);
  protected readonly confirmandoBorrar = signal<string | null>(null);
  protected readonly textoBorrarTodo = signal('');

  /** computed(): se recalcula solo cuando cambian los registros, el filtro o la búsqueda. */
  protected readonly visibles = computed(() => {
    const filtro = this.filtro();
    const texto = this.busqueda().trim().toLowerCase();
    const rut = limpiarRut(texto);
    return this.registros().filter(
      (r) =>
        (filtro === 'TODAS' || r.estado === filtro) &&
        (!texto ||
          r.alumno.nombreCompleto.toLowerCase().includes(texto) ||
          r.id.startsWith(texto) ||
          (rut.length >= 3 && limpiarRut(r.alumno.rut).includes(rut))),
    );
  });

  protected readonly conteo = computed(() => {
    const conteo: Record<Filtro, number> = {
      TODAS: 0,
      APROBADA: 0,
      RECHAZADA: 0,
      EN_REVISION: 0,
    };
    for (const r of this.registros()) {
      conteo.TODAS++;
      conteo[r.estado]++;
    }
    return conteo;
  });

  protected readonly filtros: { valor: Filtro; texto: string }[] = [
    { valor: 'TODAS', texto: 'Todas' },
    { valor: 'APROBADA', texto: 'Aprobadas' },
    { valor: 'RECHAZADA', texto: 'Rechazadas' },
    { valor: 'EN_REVISION', texto: 'En revisión' },
  ];

  constructor() {
    if (this.sesion.token()) {
      this.cargar();
    }
  }

  protected entrar(token: string): void {
    if (!token.trim()) {
      return;
    }
    this.sesion.guardar(token.trim());
    this.cargar();
  }

  protected salir(): void {
    this.sesion.salir();
    this.registros.set([]);
    this.aviso.set(null);
    this.error.set(null);
  }

  protected cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.admin
      .listar()
      .pipe(
        finalize(() => this.cargando.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (registros) => this.registros.set(registros),
        error: (error: unknown) => this.manejarError(error),
      });
  }

  protected alternar(id: string): void {
    this.abierta.update((actual) => (actual === id ? null : id));
    this.confirmandoBorrar.set(null);
  }

  protected borrar(registro: ResumenJustificacion): void {
    this.admin
      .eliminar(registro.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.registros.update((lista) => lista.filter((r) => r.id !== registro.id));
          this.confirmandoBorrar.set(null);
          this.aviso.set(`Se borró la justificación de ${registro.alumno.nombreCompleto}.`);
        },
        error: (error: unknown) => this.manejarError(error),
      });
  }

  protected borrarTodo(): void {
    if (this.textoBorrarTodo() !== CONFIRMACION_BORRAR_TODO) {
      return;
    }
    this.admin
      .borrarTodo()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ eliminadas }) => {
          this.registros.set([]);
          this.textoBorrarTodo.set('');
          this.aviso.set(`Se borraron ${eliminadas} justificaciones. La base quedó vacía.`);
        },
        error: (error: unknown) => this.manejarError(error),
      });
  }

  protected enviarAvisos(): void {
    this.admin
      .enviarAvisos()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ correos, asignaturas }) => {
          this.aviso.set(
            correos
              ? `Se enviaron ${correos} correo(s) a coordinación (${asignaturas} asignatura(s)).`
              : 'No había avisos pendientes de licencias que ya empezaron.',
          );
          this.cargar();
        },
        error: (error: unknown) => this.manejarError(error),
      });
  }

  protected rut(valor: string): string {
    return formatearRut(valor);
  }

  protected fecha(valor: string): string {
    return formatearFecha(valor);
  }

  protected fechaHora(iso: string): string {
    return new Date(iso).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
  }

  protected carrera(codigo: string): string {
    return nombreCarrera(codigo);
  }

  protected avisadas(registro: ResumenJustificacion): number {
    return registro.asignaturas.filter((a) => a.avisada).length;
  }

  private manejarError(error: unknown): void {
    if (error instanceof HttpErrorResponse && error.status === 403) {
      this.sesion.salir();
      this.registros.set([]);
      this.error.set('Token inválido o vencido. Vuelve a ingresarlo.');
      return;
    }
    this.error.set('No pudimos completar la acción. Revisa tu conexión e inténtalo de nuevo.');
  }
}
