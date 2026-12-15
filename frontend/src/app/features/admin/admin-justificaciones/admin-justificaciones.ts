import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  CONFIRMACION_BORRAR_TODO,
  type Estado,
  MAX_MOTIVO_RECHAZO,
  type ResumenJustificacion,
  type Revision,
  diasEntre,
  formatearFecha,
  formatearRut,
  limpiarRut,
} from '@shared';
import { finalize } from 'rxjs';
import { AdminSesion } from '../../../core/admin-sesion';
import { CarrerasService } from '../../../core/carreras.service';
import { AdminPendientes } from '../admin-pendientes';
import { AdminService } from '../admin.service';
import { Paginacion } from '../paginacion/paginacion';

type Filtro = Estado | 'TODAS';

const ETIQUETAS: Record<Estado, string> = {
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
  EN_REVISION: 'En revisión',
};

/** Sección /admin/justificaciones: revisar, aprobar o rechazar, avisar y borrar. */
@Component({
  selector: 'app-admin-justificaciones',
  imports: [Paginacion],
  templateUrl: './admin-justificaciones.html',
  styleUrls: ['../admin-comun.scss', './admin-justificaciones.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminJustificaciones {
  private readonly admin = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sesion = inject(AdminSesion);
  private readonly pendientes = inject(AdminPendientes);
  private readonly carreras = inject(CarrerasService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly etiquetas = ETIQUETAS;
  protected readonly confirmacionBorrarTodo = CONFIRMACION_BORRAR_TODO;

  protected readonly registros = signal<ResumenJustificacion[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Resultado de la última acción (se anuncia a lectores de pantalla). */
  protected readonly aviso = signal<string | null>(null);

  /** Se abre en "En revisión": es lo que hay que atender. */
  protected readonly filtro = signal<Filtro>('EN_REVISION');
  protected readonly busqueda = signal('');
  protected readonly abierta = signal<string | null>(null);
  protected readonly confirmandoBorrar = signal<string | null>(null);
  protected readonly textoBorrarTodo = signal('');
  protected readonly borrandoTodo = signal(false);

  /** PDF de la justificación abierta (URL `blob:` local; se libera al cerrar). */
  private urlPdf: string | null = null;
  protected readonly pdf = signal<string | null>(null);
  protected readonly cargandoPdf = signal(false);
  protected readonly errorPdf = signal<string | null>(null);
  /** Revisión en curso de la justificación abierta. */
  protected readonly rechazando = signal(false);
  protected readonly motivo = signal('');
  protected readonly errorMotivo = signal<string | null>(null);
  protected readonly guardandoRevision = signal(false);
  protected readonly maxMotivo = MAX_MOTIVO_RECHAZO;

  protected readonly opcionesPorPagina = [10, 25, 50] as const;
  protected readonly porPagina = signal(10);
  /** linkedSignal: vuelve a la página 1 cada vez que cambia el filtro, la búsqueda o el tamaño de página. */
  protected readonly pagina = linkedSignal({
    source: () => [this.filtro(), this.busqueda(), this.porPagina()],
    computation: () => 1,
  });

  /** computed(): se recalcula solo cuando cambian los registros, el filtro o la búsqueda. */
  protected readonly filtradas = computed(() => {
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

  /** La página pedida, ajustada si quedó fuera de rango (p. ej. al borrar la última de la página). */
  protected readonly paginaActual = computed(() =>
    Math.min(this.pagina(), Math.max(1, Math.ceil(this.filtradas().length / this.porPagina()))),
  );

  /** Las de la página actual. */
  protected readonly visibles = computed(() => {
    const inicio = (this.paginaActual() - 1) * this.porPagina();
    return this.filtradas().slice(inicio, inicio + this.porPagina());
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
    this.carreras.cargar().pipe(takeUntilDestroyed()).subscribe({ error: () => undefined });
    this.cargar();
    // El número de la barra superior sigue a esta lista (al aprobar, rechazar, borrar o actualizar).
    effect(() => this.pendientes.cantidad.set(this.conteo().EN_REVISION));
    this.destroyRef.onDestroy(() => this.liberarPdf());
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

  protected alternar(registro: ResumenJustificacion): void {
    const abrir = this.abierta() !== registro.id;
    this.cerrarDetalle();
    if (!abrir) {
      return;
    }
    this.abierta.set(registro.id);
    if (registro.documentoDisponible) {
      this.cargarPdf(registro.id);
    }
  }

  protected irAPagina(pagina: number): void {
    this.cerrarDetalle();
    this.pagina.set(pagina);
    // La lista cambia arriba de donde está el usuario: se lleva la vista al inicio de la tabla.
    this.host.nativeElement
      .querySelector('.tabla')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  protected cambiarPorPagina(cantidad: number): void {
    this.cerrarDetalle();
    this.porPagina.set(cantidad);
  }

  protected aprobar(registro: ResumenJustificacion): void {
    this.enviarRevision(registro, { decision: 'APROBADA' });
  }

  protected rechazar(registro: ResumenJustificacion): void {
    const comentario = this.motivo().trim();
    if (!comentario) {
      this.errorMotivo.set('Escribe el motivo del rechazo.');
      return;
    }
    this.enviarRevision(registro, { decision: 'RECHAZADA', comentario });
  }

  protected cancelarRechazo(): void {
    this.rechazando.set(false);
    this.motivo.set('');
    this.errorMotivo.set(null);
  }

  protected borrar(registro: ResumenJustificacion): void {
    this.admin
      .eliminar(registro.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.registros.update((lista) => lista.filter((r) => r.id !== registro.id));
          this.cerrarDetalle();
          this.aviso.set(`Se borró la justificación de ${registro.alumno.nombreCompleto}.`);
        },
        error: (error: unknown) => this.manejarError(error),
      });
  }

  protected abrirBorrarTodo(dialogo: HTMLDialogElement): void {
    this.textoBorrarTodo.set('');
    dialogo.showModal();
  }

  protected clicFueraBorrarTodo(evento: MouseEvent, dialogo: HTMLDialogElement): void {
    if (evento.target === dialogo && !this.borrandoTodo()) {
      dialogo.close();
    }
  }

  protected borrarTodo(dialogo: HTMLDialogElement): void {
    if (this.textoBorrarTodo() !== CONFIRMACION_BORRAR_TODO || this.borrandoTodo()) {
      return;
    }
    this.borrandoTodo.set(true);
    this.admin
      .borrarTodo()
      .pipe(
        finalize(() => this.borrandoTodo.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ eliminadas }) => {
          dialogo.close();
          this.cerrarDetalle();
          this.registros.set([]);
          this.textoBorrarTodo.set('');
          this.aviso.set(`Se borraron ${eliminadas} justificaciones.`);
        },
        error: (error: unknown) => {
          dialogo.close();
          this.manejarError(error);
        },
      });
  }

  protected enviarAvisos(): void {
    this.admin
      .enviarAvisos()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ correos, asignaturas, sinCoordinador }) => {
          this.aviso.set(
            (correos
              ? `Se enviaron ${correos} correo(s) a coordinación (${asignaturas} asignatura(s)).`
              : 'No había avisos pendientes de licencias que ya empezaron.') +
              (sinCoordinador
                ? ` ${sinCoordinador} aviso(s) esperan que la asignatura tenga coordinador/a (Asignaturas → Sin coordinador/a).`
                : ''),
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
    return this.carreras.nombre(codigo);
  }

  /** Días de licencia, contando el primero y el último. */
  protected dias(registro: ResumenJustificacion): number {
    return diasEntre(registro.fechaDesde, registro.fechaHasta ?? registro.fechaDesde) + 1;
  }

  protected avisadas(registro: ResumenJustificacion): number {
    return registro.asignaturas.filter((a) => a.avisada).length;
  }

  private enviarRevision(registro: ResumenJustificacion, revision: Revision): void {
    this.guardandoRevision.set(true);
    this.error.set(null);
    this.admin
      .revisar(registro.id, revision)
      .pipe(
        finalize(() => this.guardandoRevision.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (actualizado) => {
          this.registros.update((lista) =>
            lista.map((r) => (r.id === actualizado.id ? actualizado : r)),
          );
          this.cerrarDetalle();
          this.aviso.set(
            revision.decision === 'APROBADA'
              ? `Se aprobó la justificación de ${registro.alumno.nombreCompleto}. Se avisará a coordinación según las fechas de la licencia.`
              : `Se rechazó la justificación de ${registro.alumno.nombreCompleto}. El motivo quedó guardado.`,
          );
        },
        error: (error: unknown) => this.manejarError(error),
      });
  }

  private cargarPdf(id: string): void {
    this.cargandoPdf.set(true);
    this.admin
      .documento(id)
      .pipe(
        finalize(() => this.cargandoPdf.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (blob) => {
          if (this.abierta() !== id) {
            return; // se cerró (o se abrió otra) mientras cargaba
          }
          this.liberarPdf();
          // Se prepara al abrir el detalle para que "Ver certificado" sea un enlace normal
          // (abrir una pestaña después de esperar la descarga lo bloquean los navegadores).
          this.urlPdf = URL.createObjectURL(blob);
          this.pdf.set(this.urlPdf);
        },
        error: (error: unknown) => {
          if (error instanceof HttpErrorResponse && error.status === 403) {
            this.manejarError(error);
            return;
          }
          this.errorPdf.set('No pudimos cargar el certificado. Prueba con "Actualizar".');
        },
      });
  }

  private cerrarDetalle(): void {
    this.abierta.set(null);
    this.confirmandoBorrar.set(null);
    this.cancelarRechazo();
    this.errorPdf.set(null);
    this.liberarPdf();
  }

  private liberarPdf(): void {
    if (this.urlPdf) {
      URL.revokeObjectURL(this.urlPdf);
      this.urlPdf = null;
    }
    this.pdf.set(null);
  }

  private manejarError(error: unknown): void {
    if (error instanceof HttpErrorResponse && error.status === 403) {
      this.sesion.vencer(); // el contenedor vuelve a pedir el token
      return;
    }
    if (error instanceof HttpErrorResponse && error.status === 409) {
      this.cerrarDetalle();
      this.error.set('Esta justificación ya había sido revisada. Se actualizó la lista.');
      this.cargar();
      return;
    }
    this.error.set('No pudimos completar la acción. Revisa tu conexión e inténtalo de nuevo.');
  }
}
