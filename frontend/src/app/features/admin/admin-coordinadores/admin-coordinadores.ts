import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  type CoordinadorAdmin,
  CoordinadorEntradaSchema,
  ErrorValidacionSchema,
  erroresPorCampo,
} from '@shared';
import { finalize } from 'rxjs';
import { AdminSesion } from '../../../core/admin-sesion';
import { AdminService } from '../admin.service';
import { Paginacion } from '../paginacion/paginacion';

type Campo = 'nombre' | 'correo';

const POR_PAGINA = 10;

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * Sección /admin/coordinadores. Cada persona se escribe una vez: cambiar su correo aquí lo cambia en todas sus
 * asignaturas (y en los avisos que todavía no se han enviado).
 */
@Component({
  selector: 'app-admin-coordinadores',
  imports: [Paginacion],
  templateUrl: './admin-coordinadores.html',
  styleUrls: ['../admin-comun.scss', '../admin-asignaturas/admin-asignaturas.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminCoordinadores {
  private readonly admin = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sesion = inject(AdminSesion);

  protected readonly coordinadores = signal<CoordinadorAdmin[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly aviso = signal<string | null>(null);

  /** Id del coordinador/a que se edita (null = agregando). */
  protected readonly editando = signal<string | null>(null);
  protected readonly datos = signal<Record<Campo, string>>({ nombre: '', correo: '' });
  protected readonly errores = signal<Partial<Record<Campo, string>>>({});
  protected readonly errorFormulario = signal<string | null>(null);
  protected readonly guardando = signal(false);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');

  protected readonly porEliminar = signal<CoordinadorAdmin | null>(null);
  protected readonly eliminando = signal(false);
  private readonly confirmacion = viewChild.required<ElementRef<HTMLDialogElement>>('confirmacion');

  protected readonly busqueda = signal('');
  protected readonly pagina = linkedSignal({ source: this.busqueda, computation: () => 1 });

  protected readonly filtrados = computed(() => {
    const texto = normalizar(this.busqueda().trim());
    return this.coordinadores().filter(
      (c) => !texto || [c.nombre, c.correo].some((campo) => normalizar(campo).includes(texto)),
    );
  });

  protected readonly paginaActual = computed(() =>
    Math.min(this.pagina(), Math.max(1, Math.ceil(this.filtrados().length / POR_PAGINA))),
  );

  protected readonly visibles = computed(() => {
    const inicio = (this.paginaActual() - 1) * POR_PAGINA;
    return this.filtrados().slice(inicio, inicio + POR_PAGINA);
  });

  constructor() {
    this.cargar();
  }

  protected cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.admin
      .listarCoordinadores()
      .pipe(
        finalize(() => this.cargando.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (lista) => this.coordinadores.set(lista),
        error: (error: unknown) => this.manejarError(error),
      });
  }

  protected escribir(campo: Campo, valor: string): void {
    this.datos.update((datos) => ({ ...datos, [campo]: valor }));
    this.errores.update(({ [campo]: _, ...resto }) => resto);
  }

  protected nuevo(): void {
    this.limpiar();
    this.aviso.set(null);
    this.abrirModal();
  }

  protected editar(coordinador: CoordinadorAdmin): void {
    this.limpiar();
    this.editando.set(coordinador.id);
    this.datos.set({ nombre: coordinador.nombre, correo: coordinador.correo });
    this.aviso.set(null);
    this.abrirModal();
  }

  protected cancelar(): void {
    const dialogo = this.dialogo().nativeElement;
    if (dialogo.open) {
      dialogo.close(); // dispara (close) → limpiar()
    } else {
      this.limpiar();
    }
  }

  protected limpiar(): void {
    this.editando.set(null);
    this.datos.set({ nombre: '', correo: '' });
    this.errores.set({});
    this.errorFormulario.set(null);
  }

  protected clicFuera(evento: MouseEvent, dialogo: HTMLDialogElement): void {
    if (evento.target === dialogo && !this.eliminando()) {
      dialogo.close();
    }
  }

  protected guardar(): void {
    const resultado = CoordinadorEntradaSchema.safeParse(this.datos());
    if (!resultado.success) {
      this.errores.set(erroresPorCampo(resultado.error));
      return;
    }
    const id = this.editando();
    this.guardando.set(true);
    (id
      ? this.admin.actualizarCoordinador(id, resultado.data)
      : this.admin.crearCoordinador(resultado.data)
    )
      .pipe(
        finalize(() => this.guardando.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (guardado) => {
          this.coordinadores.update((lista) =>
            [...lista.filter((c) => c.id !== guardado.id), guardado].sort((a, b) =>
              a.nombre.localeCompare(b.nombre, 'es'),
            ),
          );
          this.aviso.set(
            id
              ? `Se guardaron los cambios de ${guardado.nombre}` +
                  (guardado.asignaturas ? ` (en sus ${guardado.asignaturas} asignatura(s)).` : '.')
              : `Se agregó a ${guardado.nombre}. Ahora puedes asignarle asignaturas.`,
          );
          this.cancelar();
        },
        error: (error: unknown) => this.manejarError(error),
      });
  }

  protected pedirEliminar(coordinador: CoordinadorAdmin): void {
    this.aviso.set(null);
    this.porEliminar.set(coordinador);
    this.confirmacion().nativeElement.showModal();
    setTimeout(() =>
      this.confirmacion().nativeElement.querySelector<HTMLButtonElement>('[data-foco]')?.focus(),
    );
  }

  protected confirmarEliminar(): void {
    const coordinador = this.porEliminar();
    if (!coordinador) {
      return;
    }
    this.eliminando.set(true);
    this.admin
      .eliminarCoordinador(coordinador.id)
      .pipe(
        finalize(() => this.eliminando.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.coordinadores.update((lista) => lista.filter((c) => c.id !== coordinador.id));
          this.confirmacion().nativeElement.close();
          this.aviso.set(`Se eliminó a ${coordinador.nombre}.`);
        },
        error: (error: unknown) => {
          this.confirmacion().nativeElement.close();
          this.manejarError(error);
        },
      });
  }

  private abrirModal(): void {
    this.dialogo().nativeElement.showModal();
    setTimeout(() => this.dialogo().nativeElement.querySelector<HTMLInputElement>('input')?.focus());
  }

  private manejarError(error: unknown): void {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 403) {
        this.sesion.vencer();
        return;
      }
      const cuerpo = ErrorValidacionSchema.safeParse(error.error);
      if ((error.status === 400 || error.status === 409) && cuerpo.success) {
        if (Object.keys(cuerpo.data.errores).length) {
          this.errores.set(cuerpo.data.errores);
        } else if (this.dialogo().nativeElement.open) {
          this.errorFormulario.set(cuerpo.data.message);
        } else {
          this.error.set(cuerpo.data.message); // p. ej. "coordina 3 asignaturas"
        }
        return;
      }
      if (error.status === 404) {
        this.cancelar();
        this.error.set('Ese coordinador/a ya no existe. Se actualizó la lista.');
        this.cargar();
        return;
      }
    }
    const mensaje = 'No pudimos completar la acción. Revisa tu conexión e inténtalo de nuevo.';
    if (this.dialogo().nativeElement.open) {
      this.errorFormulario.set(mensaje);
    } else {
      this.error.set(mensaje);
    }
  }
}
