import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  computed,
  inject,
  signal,
  viewChild,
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
import { AdminSesion } from '../../../core/admin-sesion';
import { AdminService } from '../admin.service';
import { Paginacion } from '../paginacion/paginacion';

type Campo = 'nrc' | 'nombre' | 'coordinador' | 'coordinadorEmail';

const VACIO: Record<Campo, string> = { nrc: '', nombre: '', coordinador: '', coordinadorEmail: '' };

const POR_PAGINA = 10;

/** Para buscar sin importar tildes ni mayúsculas: "Kinesiología" coincide con "kinesiologia". */
const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * Sección /admin/asignaturas. Catálogo de asignaturas por carrera: lo que ve el estudiante en el formulario y a quién se avisa.
 * Se guarda en la misma BD que las justificaciones (en Render, la tabla `asignaturas` de PostgreSQL).
 */
@Component({
  selector: 'app-admin-asignaturas',
  imports: [Paginacion],
  templateUrl: './admin-asignaturas.html',
  styleUrls: ['../admin-comun.scss', './admin-asignaturas.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminAsignaturas {
  private readonly admin = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sesion = inject(AdminSesion);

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
  /** Error general mientras el modal está abierto (se muestra dentro del modal, no detrás). */
  protected readonly errorFormulario = signal<string | null>(null);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly confirmacion = viewChild.required<ElementRef<HTMLDialogElement>>('confirmacion');
  /** Asignatura que se está por eliminar (abre la confirmación). */
  protected readonly porEliminar = signal<AsignaturaCatalogo | null>(null);
  protected readonly eliminando = signal(false);

  protected readonly busqueda = signal('');
  protected readonly pagina = signal(1);

  /** Las de la carrera elegida que coinciden con la búsqueda (NRC, nombre, coordinador/a o correo). */
  protected readonly filtradas = computed(() => {
    const texto = normalizar(this.busqueda().trim());
    return this.asignaturas().filter(
      (a) =>
        a.carrera === this.carrera() &&
        (!texto ||
          [a.nrc, a.nombre, a.coordinador, a.coordinadorEmail].some((campo) =>
            normalizar(campo).includes(texto),
          )),
    );
  });

  protected readonly totalPaginas = computed(() =>
    Math.max(1, Math.ceil(this.filtradas().length / POR_PAGINA)),
  );

  /** La página pedida, ajustada si quedó fuera de rango (p. ej. al eliminar la última de la página). */
  protected readonly paginaActual = computed(() => Math.min(this.pagina(), this.totalPaginas()));

  /** Las 10 de la página actual. */
  protected readonly visibles = computed(() => {
    const inicio = (this.paginaActual() - 1) * POR_PAGINA;
    return this.filtradas().slice(inicio, inicio + POR_PAGINA);
  });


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

  protected buscar(texto: string): void {
    this.busqueda.set(texto);
    this.pagina.set(1);
  }

  protected irA(pagina: number): void {
    this.pagina.set(pagina);
  }

  protected elegirCarrera(codigo: CodigoCarrera): void {
    this.carrera.set(codigo);
    this.pagina.set(1);
    this.cancelar();
    this.aviso.set(null);
  }

  protected escribir(campo: Campo, valor: string): void {
    this.datos.update((datos) => ({ ...datos, [campo]: valor }));
    this.errores.update(({ [campo]: _, ...resto }) => resto);
  }

  protected nueva(): void {
    this.limpiarFormulario();
    this.aviso.set(null);
    this.abrirModal();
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
    this.errorFormulario.set(null);
    this.aviso.set(null);
    this.abrirModal();
  }

  /** Cierra el modal (botones Cancelar / ✕, Esc, clic fuera o después de guardar). */
  protected cancelar(): void {
    const dialogo = this.dialogo().nativeElement;
    if (dialogo.open) {
      dialogo.close(); // dispara (close) → alCerrar()
    } else {
      this.limpiarFormulario();
    }
  }

  protected alCerrar(): void {
    this.limpiarFormulario();
  }

  /** Clic en el fondo oscuro (fuera del contenido del modal): se cierra. */
  protected clicFuera(evento: MouseEvent): void {
    if (evento.target === this.dialogo().nativeElement) {
      this.cancelar();
    }
  }

  private abrirModal(): void {
    this.dialogo().nativeElement.showModal();
    // Al agregar, el cursor parte en el NRC; al editar (NRC bloqueado), en el nombre.
    setTimeout(() =>
      this.dialogo()
        .nativeElement.querySelector<HTMLInputElement>('input:not([disabled])')
        ?.focus(),
    );
  }

  private limpiarFormulario(): void {
    this.editando.set(null);
    this.datos.set({ ...VACIO });
    this.errores.set({});
    this.errorFormulario.set(null);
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

  protected pedirEliminar(asignatura: AsignaturaCatalogo): void {
    this.aviso.set(null);
    this.porEliminar.set(asignatura);
    this.confirmacion().nativeElement.showModal();
    // Lo seguro por defecto: Enter o Espacio cancelan, no eliminan.
    setTimeout(() =>
      this.confirmacion().nativeElement.querySelector<HTMLButtonElement>('[data-foco]')?.focus(),
    );
  }

  protected cerrarConfirmacion(): void {
    this.confirmacion().nativeElement.close(); // dispara (close) → porEliminar = null
  }

  protected clicFueraConfirmacion(evento: MouseEvent): void {
    if (evento.target === this.confirmacion().nativeElement && !this.eliminando()) {
      this.cerrarConfirmacion();
    }
  }

  protected confirmarEliminar(): void {
    const asignatura = this.porEliminar();
    if (!asignatura) {
      return;
    }
    this.eliminando.set(true);
    this.admin
      .eliminarAsignatura(asignatura.nrc)
      .pipe(
        finalize(() => this.eliminando.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.asignaturas.update((lista) => lista.filter((a) => a.nrc !== asignatura.nrc));
          this.cerrarConfirmacion();
          this.aviso.set(`Se eliminó ${asignatura.nombre} (NRC ${asignatura.nrc}).`);
        },
        error: (error: unknown) => {
          this.cerrarConfirmacion();
          this.manejarError(error);
        },
      });
  }

  private manejarError(error: unknown): void {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 403) {
        this.sesion.vencer(); // el contenedor vuelve a pedir el token
        return;
      }
      // 400 (datos inválidos) o 409 (NRC repetido / catálogo de solo lectura): { message, errores }.
      const cuerpo = ErrorValidacionSchema.safeParse(error.error);
      if ((error.status === 400 || error.status === 409) && cuerpo.success) {
        this.errores.set(cuerpo.data.errores);
        if (!Object.keys(cuerpo.data.errores).length) {
          this.errorFormulario.set(cuerpo.data.message);
        }
        return;
      }
      if (error.status === 404) {
        this.cancelar();
        this.error.set('Esa asignatura ya no existe. Se actualizó la lista.');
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
