import { TestBed } from '@angular/core/testing';
import { Paginacion } from './paginacion';

describe('Paginacion', () => {
  /** Lo que se ve en los botones de página: "1 … 4 5 6 … 12". */
  function render(total: number, pagina: number, porPagina = 10) {
    const fixture = TestBed.createComponent(Paginacion);
    fixture.componentRef.setInput('total', total);
    fixture.componentRef.setInput('pagina', pagina);
    fixture.componentRef.setInput('porPagina', porPagina);
    fixture.detectChanges();
    const elemento = fixture.nativeElement as HTMLElement;
    const botones = [
      ...elemento.querySelectorAll('.paginacion__boton:not([aria-label*="anterior"]):not([aria-label*="siguiente"]), .paginacion__salto'),
    ]
      .map((e) => e.textContent!.trim())
      .join(' ');
    return { fixture, elemento, botones };
  }

  it('no se muestra con una sola página', () => {
    expect(render(8, 1).elemento.querySelector('nav')).toBeNull();
  });

  it('muestra el rango y todas las páginas cuando son pocas', () => {
    const { elemento, botones } = render(23, 2);
    expect(elemento.textContent).toContain('11–20 de 23');
    expect(botones).toBe('1 2 3');
  });

  it('resume con … cuando son muchas', () => {
    expect(render(120, 6).botones).toBe('1 … 5 6 7 … 12');
    expect(render(120, 1).botones).toBe('1 2 … 12');
    // Un solo número de salto se muestra en vez de "…".
    expect(render(120, 4).botones).toBe('1 2 3 4 5 … 12');
  });

  it('avisa la página elegida y desactiva las flechas en los extremos', () => {
    const { fixture, elemento } = render(30, 3);
    const elegidas: number[] = [];
    fixture.componentInstance.cambiar.subscribe((n) => elegidas.push(n));
    const siguiente = elemento.querySelector<HTMLButtonElement>('[aria-label="Página siguiente"]')!;
    expect(siguiente.disabled).toBe(true);
    elemento.querySelector<HTMLButtonElement>('[aria-label="Página 1"]')!.click();
    elemento.querySelector<HTMLButtonElement>('[aria-label="Página 3"]')!.click(); // ya es la actual
    expect(elegidas).toEqual([1]);
  });
});
