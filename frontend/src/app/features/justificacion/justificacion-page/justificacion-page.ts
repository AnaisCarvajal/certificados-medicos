import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import {
  type Asignatura,
  CONVERTIBLES_A_PDF,
  DOCUMENTO,
  DOMINIO_CORREO,
  ErrorValidacionSchema,
  JustificacionSchema,
  MAX_ASIGNATURAS,
  MENSAJES_DOCUMENTO,
  type ResultadoJustificacion,
  TEXTOS_ACEPTACION,
  esConvertibleAPdf,
  esRutValido,
  etiquetaAsignatura,
  etiquetaSemestre,
  formatearRut,
} from '@shared';
import { finalize, forkJoin } from 'rxjs';
import { CarrerasService } from '../../../core/carreras.service';
import { FieldError } from '../../../shared/field-error/field-error';
import { imagenAPdf } from '../imagen-a-pdf';
import { JustificacionField, createJustificacionForm } from '../justificacion.form';
import { JustificacionesService } from '../justificaciones.service';

type EstadoAsignaturas = 'cargando' | 'listo' | 'error';

@Component({
  selector: 'app-justificacion-page',
  imports: [ReactiveFormsModule, FieldError],
  templateUrl: './justificacion-page.html',
  styleUrl: './justificacion-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JustificacionPage {
  private readonly service = inject(JustificacionesService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly form = createJustificacionForm(this.fb);
  /** Carreras desde la BD (se cargan junto con las asignaturas). */
  private readonly carrerasService = inject(CarrerasService);
  protected readonly carreras = this.carrerasService.lista;
  protected readonly dominioCorreo = DOMINIO_CORREO;
  protected readonly maxAsignaturas = MAX_ASIGNATURAS;
  protected readonly textos = TEXTOS_ACEPTACION;
  protected readonly accept = [DOCUMENTO.extension, DOCUMENTO.mime, ...CONVERTIBLES_A_PDF].join(
    ',',
  );
  protected readonly maxSizeMb = DOCUMENTO.maxSizeMb;
  protected readonly etiquetaAsignatura = etiquetaAsignatura;

  protected readonly asignaturas = signal<Asignatura[]>([]);
  protected readonly estadoAsignaturas = signal<EstadoAsignaturas>('cargando');

  protected readonly convirtiendo = signal(false);
  protected readonly convertidoDesde = signal<string | null>(null);
  protected readonly errorConversion = signal<string | null>(null);

  protected readonly submitted = signal(false);
  protected readonly sending = signal(false);
  protected readonly sendError = signal<string | null>(null);
  protected readonly erroresServidor = signal<Record<string, string>>({});
  protected readonly resultado = signal<ResultadoJustificacion | null>(null);
  protected readonly asignaturasEnviadas = signal<Asignatura[]>([]);

  constructor() {
    this.cargarAsignaturas();
    // Si el estudiante corrige un campo, se borra el error que había devuelto el servidor para ese campo.
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (Object.keys(this.erroresServidor()).length) {
        this.erroresServidor.set({});
      }
    });
    // Al cambiar de carrera se quitan las asignaturas elegidas que no son de la nueva.
    this.form.controls.carrera.valueChanges.pipe(takeUntilDestroyed()).subscribe((carrera) => {
      const codigos = this.form.controls.codigos;
      for (let i = codigos.length - 1; i >= 0; i--) {
        const asignatura = this.asignaturas().find((a) => a.codigo === codigos.at(i).value);
        if (asignatura && !asignatura.carreras.some((c) => c.carrera === carrera)) {
          codigos.removeAt(i);
        }
      }
    });
  }

  protected cargarAsignaturas(): void {
    this.estadoAsignaturas.set('cargando');
    forkJoin({
      asignaturas: this.service.asignaturas(),
      carreras: this.carrerasService.cargar(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ asignaturas }) => {
          this.asignaturas.set(asignaturas);
          this.estadoAsignaturas.set('listo');
        },
        error: () => this.estadoAsignaturas.set('error'),
      });
  }

  /** Agrega al FormArray la asignatura elegida en el select y deja el select listo para elegir otra. */
  protected agregarAsignatura(selector: HTMLSelectElement): void {
    const codigo = selector.value;
    selector.value = '';
    const codigos = this.form.controls.codigos;
    if (codigo && !codigos.value.includes(codigo) && codigos.length < MAX_ASIGNATURAS) {
      codigos.push(this.fb.control(codigo));
    }
  }

  protected quitarAsignatura(indice: number): void {
    this.form.controls.codigos.removeAt(indice);
  }

  /** Las de la carrera elegida que todavía no se agregan (así no se puede elegir dos veces la misma). */
  protected asignaturasDisponibles(): Asignatura[] {
    const carrera = this.form.controls.carrera.value;
    const elegidas = this.form.controls.codigos.value;
    return this.asignaturas().filter(
      (a) => a.carreras.some((c) => c.carrera === carrera) && !elegidas.includes(a.codigo),
    );
  }

  /** Las disponibles agrupadas por semestre de la malla de la carrera elegida (las sin semestre, al final). */
  protected gruposDisponibles(): { titulo: string; asignaturas: Asignatura[] }[] {
    const carrera = this.form.controls.carrera.value;
    const semestre = (a: Asignatura) =>
      a.carreras.find((c) => c.carrera === carrera)?.semestre ?? null;
    const grupos = new Map<number | null, Asignatura[]>();
    for (const asignatura of this.asignaturasDisponibles()) {
      const s = semestre(asignatura);
      grupos.set(s, [...(grupos.get(s) ?? []), asignatura]);
    }
    return [...grupos]
      .sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))
      .map(([s, asignaturas]) => ({
        titulo: etiquetaSemestre(s),
        asignaturas: asignaturas.sort((x, y) => x.nombre.localeCompare(y.nombre, 'es')),
      }));
  }

  protected etiquetaPorNrc(codigo: string): string {
    const asignatura = this.asignaturas().find((a) => a.codigo === codigo);
    return asignatura ? etiquetaAsignatura(asignatura) : codigo;
  }

  protected errorFor(field: JustificacionField): string | null {
    if (field === 'documento' && this.errorConversion()) {
      return this.errorConversion();
    }

    const control = this.form.controls[field];

    const mostrarError = this.submitted() || control.touched || control.dirty;

    if (!mostrarError) {
      return null;
    }

    const servidor = this.erroresServidor()[field];
    if (servidor) {
      return servidor;
    }
    const errores = this.form.controls[field].errors;
    if (errores?.['schema']) {
      return String(errores['schema']);
    }
    if (field === 'fechaHasta' && this.form.errors?.['rangoFechas']) {
      return String(this.form.errors['rangoFechas']);
    }
    return null;
  }

  protected normalizeRut(): void {
    const control = this.form.controls.rut;
    if (esRutValido(control.value)) {
      control.setValue(formatearRut(control.value));
    }
  }

  protected async pickFile(picker: HTMLInputElement): Promise<void> {
    const archivo = picker.files?.item(0) ?? null;
    picker.value = '';
    this.errorConversion.set(null);
    this.convertidoDesde.set(null);
    if (!archivo || !esConvertibleAPdf(archivo.name)) {
      // PDF (o un formato no permitido, que el validador del contrato rechazará con su mensaje).
      this.form.controls.documento.setValue(archivo);
      return;
    }
    this.convirtiendo.set(true);
    this.form.controls.documento.setValue(null);
    try {
      const pdf = await imagenAPdf(archivo);
      this.form.controls.documento.setValue(pdf);
      this.convertidoDesde.set(archivo.name);
    } catch {
      this.errorConversion.set(MENSAJES_DOCUMENTO.conversion);
    } finally {
      this.convirtiendo.set(false);
    }
  }

  protected removeFile(): void {
    this.form.controls.documento.setValue(null);
    this.convertidoDesde.set(null);
    this.errorConversion.set(null);
  }

  protected fileSize(file: File): string {
    const megabytes = file.size / (1024 * 1024);
    return megabytes < 1
      ? `${Math.max(1, Math.round(file.size / 1024))} KB`
      : `${megabytes.toFixed(1).replace('.', ',')} MB`;
  }

  protected submit(): void {
    this.submitted.set(true);
    this.sendError.set(null);
    this.erroresServidor.set({});
    const { documento, ...campos } = this.form.getRawValue();
    // Mismo schema que el backend: si pasa aquí, el backend recibe los datos ya normalizados.
    const datos = JustificacionSchema.safeParse(campos);
    if (this.form.invalid || this.convirtiendo() || !datos.success || !documento) {
      // Nunca bloquear en silencio: se avisa junto al botón qué falta y se lleva al primer campo con error.
      const pendientes = this.camposConError();
      this.sendError.set(
        pendientes.length
          ? `No enviamos tu justificación: revisa ${pendientes.join(', ')} (marcados en rojo).`
          : 'No enviamos tu justificación: revisa los campos marcados en rojo.',
      );
      afterNextRender(() => this.focusFirstInvalid(), { injector: this.injector });
      return;
    }
    this.sending.set(true);
    this.service
      .enviar(datos.data, documento)
      .pipe(
        finalize(() => this.sending.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (resultado) => {
          this.asignaturasEnviadas.set(
            this.asignaturas().filter((a) => datos.data.codigos.includes(a.codigo)),
          );
          this.resultado.set(resultado);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        },
        error: (error: unknown) => this.manejarError(error),
      });
  }

  /** Tras un rechazo: conserva los datos y pide solo un nuevo certificado. */
  protected corregir(): void {
    this.resultado.set(null);
    this.removeFile();
    this.submitted.set(false);
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>('#documento')?.focus(),
      {
        injector: this.injector,
      },
    );
  }

  protected reset(): void {
    this.form.reset();
    // reset() vacía los valores, pero NO quita los controles de un FormArray: hay que vaciarlo aparte.
    this.form.controls.codigos.clear();
    this.removeFile();
    this.submitted.set(false);
    this.sendError.set(null);
    this.erroresServidor.set({});
    this.resultado.set(null);
  }

  private manejarError(error: unknown): void {
    if (error instanceof HttpErrorResponse && (error.status === 400 || error.status === 409)) {
      const cuerpo = ErrorValidacionSchema.safeParse(error.error);
      if (cuerpo.success) {
        this.erroresServidor.set(cuerpo.data.errores);
        this.sendError.set(cuerpo.data.message);
        afterNextRender(() => this.focusFirstInvalid(), { injector: this.injector });
        return;
      }
    }
    if (error instanceof HttpErrorResponse && error.status === 413) {
      this.erroresServidor.set({ documento: MENSAJES_DOCUMENTO.tamano });
      return;
    }
    this.sendError.set(
      'No pudimos enviar tu justificación. Revisa tu conexión e inténtalo nuevamente.',
    );
  }

  private camposConError(): string[] {
    const nombres: Record<JustificacionField, string> = {
      nombreCompleto: 'tu nombre',
      rut: 'el RUT',
      correo: 'el correo institucional',
      carrera: 'la carrera',
      codigos: 'las asignaturas',
      nombreProfesional: 'el nombre del profesional',
      fechaDesde: 'el primer día de licencia',
      fechaHasta: 'el último día de licencia',
      declaracionVeraz: 'la declaración',
      consentimientoDatos: 'la autorización de uso de datos',
      documento: 'el certificado',
    };
    return (Object.keys(nombres) as JustificacionField[])
      .filter((campo) => this.errorFor(campo))
      .map((campo) => nombres[campo]);
  }

  private focusFirstInvalid(): void {
    this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }
}
