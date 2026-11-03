import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  type AsignaturaCatalogo,
  AsignaturaCatalogoSchema,
  CARRERAS,
  type CodigoCarrera,
  ErrorValidacionSchema,
  erroresPorCampo,
} from '@shared';
import { finalize } from 'rxjs';
import { AdminService } from '../admin.service';

type Campo = 'nrc' | 'nombre' | 'coordinador' | 'coordinadorEmail';

const VACIO: Record<Campo, string> = { nrc: '', nombre: '', coordinador: '', coordinadorEmail: '' };

/**
 * Catálogo de asignaturas por carrera: lo que ve el estudiante en el formulario y a quién se avisa.
 * Se guarda en la misma BD que las justificaciones (en Render, la tabla `asignaturas` de PostgreSQL).
 */
@Component({
  selector: 'app-admin-asignaturas',
  templateUrl: './admin-asignaturas.html',
  styleUrls: ['../admin-page/admin-page.scss', './admin-asignaturas.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminAsignaturas {
  private readonly admin = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);

  /** El token ya no sirve: la página vuelve a pedirlo. */
  readonly tokenInvalido = output<void>();

  protected readonly carreras = CARRERAS;
  protected readonly carrera = signal<CodigoCarrera>(CARRERAS[0].codigo);

  protected readonly asignaturas = signal<AsignaturaCatalogo[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly aviso = signal<string | null>(null);

  /** NRC que se está editando (null = agregando una nueva). */
  protected readonly editando = signal<string | null>(null);
  protected readonly datos = signal<Record<Campo, string>>({ ...VACIO });
  protected readonly errores = signal<Partial<Record<Campo, string>>>({});
  protected readonly guardando = signal(false);
  protected readonly confirmandoEliminar = signal<string | null>(null);

  protected readonly visibles = computed(() =>
    this.asignaturas().filter((a) => a.carrera === this.carrera()),
  );

  protected readonly conteo = computed(() => {
    const conteo = Object.fromEntries(CARRERAS.map((c) => [c.codigo, 0])) as Record<
      CodigoCarrera,
      number
    >;
    for (const a of this.asignaturas()) {
      conteo[a.carrera]++;
    }
    return conteo;
  });

  protected readonly nombreCarrera = computed(
    () => CARRERAS.find((c) => c.codigo === this.carrera())?.nombre ?? '',
  );

  constructor() {
    this.cargar();
  }

  protected cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.admin
      .listarAsignaturas()
      .pipe(
        finalize(() => this.cargando.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (asignaturas) => this.asignaturas.set(asignaturas),
        error: (error: unknown) => this.manejarError(error),
      });
  }

  protected elegirCarrera(codigo: CodigoCarrera): void {
    this.carrera.set(codigo);
    this.cancelar();
    this.aviso.set(null);
  }

  protected escribir(campo: Campo, valor: string): void {
    this.datos.update((datos) => ({ ...datos, [campo]: valor }));
    this.errores.update(({ [campo]: _, ...resto }) => resto);
  }

  protected editar(asignatura: AsignaturaCatalogo): void {
    this.editando.set(asignatura.nrc);
    this.datos.set({
      nrc: asignatura.nrc,
      nombre: asignatura.nombre,
      coordinador: asignatura.coordinador,
      coordinadorEmail: asignatura.coordinadorEmail,
    });
    this.errores.set({});
    this.confirmandoEliminar.set(null);
  }

  protected cancelar(): void {
    this.editando.set(null);
    this.datos.set({ ...VACIO });
    this.errores.set({});
    this.confirmandoEliminar.set(null);
  }

  protected guardar(): void {
    this.aviso.set(null);
    // Mismo schema que el backend: si pasa aquí, el backend recibe los datos ya normalizados.
    const resultado = AsignaturaCatalogoSchema.safeParse({
      ...this.datos(),
      carrera: this.carrera(),
    });
    if (!resultado.success) {
      this.errores.set(erroresPorCampo(resultado.error));
      return;
    }
    const { nrc, ...cambios } = resultado.data;
    const nrcEditado = this.editando();
    const peticion = nrcEditado
      ? this.admin.actualizarAsignatura(nrcEditado, cambios)
      : this.admin.crearAsignatura(resultado.data);
    this.guardando.set(true);
    peticion
      .pipe(
        finalize(() => this.guardando.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (guardada) => {
          this.asignaturas.update((lista) =>
            [...lista.filter((a) => a.nrc !== guardada.nrc), guardada].sort(
              (a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.nrc.localeCompare(b.nrc),
            ),
          );
          this.aviso.set(
            nrcEditado
              ? `Se guardaron los cambios de ${guardada.nombre} (NRC ${nrc}).`
              : `Se agregó ${guardada.nombre} (NRC ${nrc}) a ${this.nombreCarrera()}.`,
          );
          this.cancelar();
        },
        error: (error: unknown) => this.manejarError(error),
      });
  }

  protected eliminar(asignatura: AsignaturaCatalogo): void {
    this.admin
      .eliminarAsignatura(asignatura.nrc)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.asignaturas.update((lista) => lista.filter((a) => a.nrc !== asignatura.nrc));
          if (this.editando() === asignatura.nrc) {
            this.cancelar();
          }
          this.confirmandoEliminar.set(null);
          this.aviso.set(`Se eliminó ${asignatura.nombre} (NRC ${asignatura.nrc}).`);
        },
        error: (error: unknown) => this.manejarError(error),
      });
  }

  private manejarError(error: unknown): void {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 403) {
        this.tokenInvalido.emit();
        return;
      }
      // 400 (datos inválidos) o 409 (NRC repetido / catálogo de solo lectura): { message, errores }.
      const cuerpo = ErrorValidacionSchema.safeParse(error.error);
      if ((error.status === 400 || error.status === 409) && cuerpo.success) {
        this.errores.set(cuerpo.data.errores);
        if (!Object.keys(cuerpo.data.errores).length) {
          this.error.set(cuerpo.data.message);
        }
        return;
      }
      if (error.status === 404) {
        this.error.set('Esa asignatura ya no existe. Se actualizó la lista.');
        this.cancelar();
        this.cargar();
        return;
      }
    }
    this.error.set('No pudimos completar la acción. Revisa tu conexión e inténtalo de nuevo.');
  }
}
