import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

/**
 * Paginación del panel: "11–20 de 53", botones de página (con … cuando son muchas) y, opcionalmente,
 * cuántos mostrar por página. No guarda estado: la página la decide quien la usa.
 */
@Component({
  selector: 'app-paginacion',
  templateUrl: './paginacion.html',
  styleUrl: './paginacion.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Paginacion {
  readonly total = input.required<number>();
  readonly pagina = input.required<number>();
  readonly porPagina = input(10);
  /** Si viene, se muestra "Mostrar [10 ▾] por página" con estas opciones. */
  readonly opcionesPorPagina = input<readonly number[]>([]);
  /** Qué se está paginando, para lectores de pantalla ("Páginas de justificaciones"). */
  readonly etiqueta = input('Páginas');

  readonly cambiar = output<number>();
  readonly cambiarPorPagina = output<number>();

  protected readonly totalPaginas = computed(() =>
    Math.max(1, Math.ceil(this.total() / this.porPagina())),
  );

  protected readonly rango = computed(() => {
    const inicio = (this.pagina() - 1) * this.porPagina();
    const fin = Math.min(inicio + this.porPagina(), this.total());
    return `${inicio + 1}–${fin} de ${this.total()}`;
  });

  /** Primera, última y las vecinas de la actual; `null` = "…". Ej.: 1 … 4 [5] 6 … 12 */
  protected readonly botones = computed<(number | null)[]>(() => {
    const total = this.totalPaginas();
    const actual = this.pagina();
    const visibles = [...new Set([1, actual - 1, actual, actual + 1, total])]
      .filter((n) => n >= 1 && n <= total)
      .sort((a, b) => a - b);
    const botones: (number | null)[] = [];
    for (const n of visibles) {
      const anterior = botones.at(-1);
      if (typeof anterior === 'number' && n - anterior === 2) {
        botones.push(anterior + 1); // un solo número de salto: se muestra en vez de "…"
      } else if (typeof anterior === 'number' && n - anterior > 2) {
        botones.push(null);
      }
      botones.push(n);
    }
    return botones;
  });

  protected ir(pagina: number): void {
    if (pagina >= 1 && pagina <= this.totalPaginas() && pagina !== this.pagina()) {
      this.cambiar.emit(pagina);
    }
  }
}
