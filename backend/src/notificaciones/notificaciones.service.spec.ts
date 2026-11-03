import { Subject } from 'rxjs';
import { catalogoDePrueba } from '../../test/catalogo-de-prueba';
import type { MemoriaCatalogoRepositorio } from '../asignaturas/catalogo.repositorio';
import type { Configuracion } from '../config/configuracion';
import type { RegistroJustificacion } from '../contrato';
import { MemoriaJustificacionesRepositorio } from '../justificaciones/justificaciones.repositorio';
import type { JustificacionesService } from '../justificaciones/justificaciones.service';
import { Cartero, type Correo } from './correo';
import { NotificacionesService } from './notificaciones.service';

const HOY = '2026-09-10';

/** Igual al servicio real, pero con "hoy" fijo para que el test no dependa del calendario. */
class NotificacionesConFecha extends NotificacionesService {
  protected override hoy(): string {
    return HOY;
  }
}

/** Guarda los correos en memoria; puede fallar para un destinatario a propósito. */
class CarteroDePrueba extends Cartero {
  readonly enviados: Correo[] = [];
  falla?: string;

  async enviar(correo: Correo): Promise<void> {
    if (correo.para === this.falla) {
      throw new Error('SMTP caído');
    }
    this.enviados.push(correo);
  }
}

const ASIGNATURA_A = {
  nrc: '42301',
  nombre: 'Fundamentos de Enfermería',
  coordinador: 'Daniela Vargas',
  coordinadorEmail: 'a@example.com',
};
const ASIGNATURA_B = {
  nrc: '43401',
  nombre: 'Biomecánica',
  coordinador: 'Javiera Contreras',
  coordinadorEmail: 'b@example.com',
};

function registro(
  id: string,
  fechaDesde: string,
  fechaHasta?: string,
): RegistroJustificacion {
  return {
    id,
    creadaEn: '2026-09-01T12:00:00.000Z',
    actualizadaEn: '2026-09-01T12:00:00.000Z',
    estado: 'APROBADA',
    motivo: 'CERTIFICADO_MEDICO',
    alumno: {
      nombreCompleto: 'Anaís Rodríguez',
      rut: '12345678-5',
      correo: 'anais@alumnos.ucn.cl',
    },
    carrera: 'ENF',
    asignaturas: [ASIGNATURA_A, ASIGNATURA_B].map((a) => ({
      ...a,
      notificacion: { enviada: false },
    })),
    fechaDesde,
    fechaHasta,
    nombreProfesional: 'Juan Soto',
    verificacion: {
      metodo: 'texto',
      confianza: 100,
      legible: true,
      criterios: {
        nombreAlumno: true,
        rutAlumno: true,
        profesional: true,
        fechas: true,
        documentoMedico: true,
      },
      fechasEncontradas: [],
    },
    documento: { sha256: 'x', bytes: 1 },
    observaciones: [],
    notasInternas: [],
    aceptaciones: {
      version: '2026-10',
      declaracionVeraz: true,
      consentimientoDatos: true,
      aceptadasEn: '2026-09-01T12:00:00.000Z',
    },
  };
}

describe('NotificacionesService', () => {
  let repositorio: MemoriaJustificacionesRepositorio;
  let cartero: CarteroDePrueba;
  let servicio: NotificacionesConFecha;
  let catalogo: MemoriaCatalogoRepositorio;

  beforeEach(() => {
    repositorio = new MemoriaJustificacionesRepositorio();
    cartero = new CarteroDePrueba();
    const config = {
      notificaciones: {
        habilitadas: false,
        cron: '0 8 * * *',
        zonaHoraria: 'America/Santiago',
      },
    } as Configuracion;
    const justificaciones = {
      aprobadas: new Subject(),
    } as unknown as JustificacionesService;
    // Catálogo vacío: se usan las copias guardadas en cada justificación.
    const prueba = catalogoDePrueba();
    catalogo = prueba.repositorio;
    servicio = new NotificacionesConFecha(
      config,
      repositorio,
      cartero,
      justificaciones,
      prueba.servicio,
    );
  });

  it('a las 08:00 avisa licencias en curso y terminadas, pero no las futuras', async () => {
    await repositorio.guardar(registro('en-curso', '2026-09-09', '2026-09-11'));
    await repositorio.guardar(
      registro('terminada', '2026-09-01', '2026-09-02'),
    );
    await repositorio.guardar(registro('futura', '2026-09-15'));

    // 2 coordinadores (un correo cada uno) × 2 licencias que ya empezaron.
    expect(await servicio.enviarPendientes()).toEqual({
      correos: 2,
      asignaturas: 4,
    });
    const futura = await repositorio.buscarPorId('futura');
    expect(futura?.asignaturas.every((a) => !a.notificacion.enviada)).toBe(
      true,
    );

    const correoA = cartero.enviados.find((c) => c.para === 'a@example.com')!;
    expect(correoA.texto).toContain('del 09-09-2026 al 11-09-2026 (3 días)');
    expect(correoA.texto).toContain('AVISO RETROACTIVO');
    expect(correoA.texto).toContain('Enfermería');
    expect(correoA.texto).not.toContain('Biomecánica');

    // Un segundo envío no repite avisos.
    expect(await servicio.enviarPendientes()).toEqual({
      correos: 0,
      asignaturas: 0,
    });
  });

  it('si falla un coordinador, solo su asignatura queda pendiente', async () => {
    await repositorio.guardar(registro('r1', HOY));
    cartero.falla = 'b@example.com';

    expect(await servicio.enviarPendientes()).toEqual({
      correos: 1,
      asignaturas: 1,
    });
    const guardado = await repositorio.buscarPorId('r1');
    expect(
      guardado?.asignaturas.map((a) => [a.nrc, a.notificacion.enviada]),
    ).toEqual([
      ['42301', true],
      ['43401', false],
    ]);

    cartero.falla = undefined;
    expect(await servicio.enviarPendientes()).toEqual({
      correos: 1,
      asignaturas: 1,
    });
  });

  it('avisa al instante solo si la licencia está en curso', async () => {
    const enCurso = registro('en-curso', HOY, '2026-09-12');
    const terminada = registro('terminada', '2026-09-01');
    const futura = registro('futura', '2026-09-20');
    for (const r of [enCurso, terminada, futura]) {
      await repositorio.guardar(r);
    }

    expect(await servicio.avisarSiEstaEnCurso(futura)).toEqual({
      correos: 0,
      asignaturas: 0,
    });
    expect(await servicio.avisarSiEstaEnCurso(terminada)).toEqual({
      correos: 0,
      asignaturas: 0,
    });
    expect(await servicio.avisarSiEstaEnCurso(enCurso)).toEqual({
      correos: 2,
      asignaturas: 2,
    });
    expect(cartero.enviados.every((c) => c.texto.includes(enCurso.id))).toBe(
      true,
    );
  });

  it('avisa al correo vigente del catálogo si se corrigió después del envío', async () => {
    await repositorio.guardar(registro('r1', HOY));
    // Se cambió el coordinador/a de Biomecánica en /admin después de que se envió la justificación.
    await catalogo.guardarCoordinador({
      id: 'c-nuevo',
      nombre: 'Pedro Rojas',
      correo: 'nuevo@example.com',
    });
    await catalogo.guardarAsignatura({
      nrc: ASIGNATURA_B.nrc,
      nombre: ASIGNATURA_B.nombre,
      carrera: 'KIN',
      coordinadorId: 'c-nuevo',
    });

    await servicio.enviarPendientes();
    expect(cartero.enviados.map((c) => c.para).sort()).toEqual([
      'a@example.com',
      'nuevo@example.com',
    ]);
    const nuevo = cartero.enviados.find((c) => c.para === 'nuevo@example.com')!;
    expect(nuevo.texto).toContain('Estimado/a Pedro Rojas');
    // El nombre de la carrera sale de la BD (no de una lista en el código).
    expect(nuevo.texto).toContain('Enfermería');
  });
});
