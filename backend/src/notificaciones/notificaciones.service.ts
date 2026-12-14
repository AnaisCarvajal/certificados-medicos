import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { CronJob } from 'cron';
import { type Subscription } from 'rxjs';
import { AsignaturasService } from '../asignaturas/asignaturas.service';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import {
  type AsignaturaCatalogo,
  type AsignaturaJustificada,
  ETIQUETA_MOTIVO,
  type RegistroJustificacion,
  diasEntre,
  etapaLicencia,
  formatearFecha,
  formatearRut,
} from '../contrato';
import { JustificacionesRepositorio } from '../justificaciones/justificaciones.repositorio';
import { JustificacionesService } from '../justificaciones/justificaciones.service';
import { Cartero, type Correo } from './correo';

/** Una asignatura de una justificación que todavía no se ha avisado. */
interface AvisoPendiente {
  registro: RegistroJustificacion;
  asignatura: AsignaturaJustificada;
}

export interface ResumenEnvio {
  /** Correos enviados (uno por coordinador/a). */
  correos: number;
  /** Asignaturas avisadas (una justificación puede tener varias). */
  asignaturas: number;
  /** Avisos que siguen pendientes porque la asignatura no tiene coordinador/a asignado. */
  sinCoordinador: number;
}

/**
 * Avisa a la coordinación de cada asignatura que un estudiante tiene licencia y NO debe asistir
 * a ninguna actividad académica durante esos días. Un solo aviso por asignatura, con el rango completo:
 *
 *  - Licencia futura    → a las 08:00 del primer día de licencia.
 *  - Licencia en curso  → apenas se aprueba (si no, el estudiante podría faltar a la prueba de la mañana
 *                         e ir a la de la tarde antes de que coordinación se entere).
 *  - Licencia terminada → a las 08:00 siguientes, marcado como aviso retroactivo.
 *
 * Un correo por coordinador/a, con todos sus estudiantes. Por proporcionalidad (Ley 21.719) el correo lleva
 * solo lo necesario: nombre, RUT, carrera, asignatura y fechas. Nunca diagnóstico ni certificado.
 */
@Injectable()
export class NotificacionesService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NotificacionesService.name);
  private tarea?: CronJob;
  private suscripcion?: Subscription;
  /** Los envíos se hacen de a uno (cron, llamada manual y avisos inmediatos) para no avisar dos veces. */
  private cola: Promise<unknown> = Promise.resolve();

  constructor(
    @Inject(CONFIGURACION) private readonly config: Configuracion,
    private readonly repositorio: JustificacionesRepositorio,
    private readonly cartero: Cartero,
    private readonly justificaciones: JustificacionesService,
    private readonly asignaturas: AsignaturasService,
  ) {}

  onApplicationBootstrap(): void {
    const { habilitadas, cron, zonaHoraria } = this.config.notificaciones;
    if (!habilitadas) {
      this.logger.log('Notificaciones automáticas deshabilitadas');
      return;
    }
    this.tarea = CronJob.from({
      cronTime: cron,
      timeZone: zonaHoraria,
      start: true,
      onTick: () => {
        this.enviarPendientes().catch((error: unknown) =>
          this.logger.error(`Falló el envío programado: ${String(error)}`),
        );
      },
    });
    this.suscripcion = this.justificaciones.aprobadas.subscribe((registro) => {
      this.avisarSiEstaEnCurso(registro).catch((error: unknown) =>
        this.logger.error(`Falló el aviso inmediato: ${String(error)}`),
      );
    });
    this.logger.log(
      `Notificaciones programadas: "${cron}" (${zonaHoraria}). Próxima: ${this.tarea.nextDate().toISO()}`,
    );
  }

  onApplicationShutdown(): void {
    void this.tarea?.stop();
    this.suscripcion?.unsubscribe();
  }

  /**
   * Lo que corre a las 08:00 (también: POST /api/admin/notificaciones/enviar).
   * Avisa toda asignatura aprobada y pendiente cuya licencia ya empezó (en curso o terminada).
   * Las licencias futuras esperan a su primer día.
   */
  enviarPendientes(): Promise<ResumenEnvio> {
    const hoy = this.hoy();
    return this.enCola(() =>
      this.enviar((registro) => registro.fechaDesde <= hoy),
    );
  }

  /** Aviso inmediato: solo si la licencia está en curso hoy. Las demás siguen la regla de las 08:00. */
  avisarSiEstaEnCurso(registro: RegistroJustificacion): Promise<ResumenEnvio> {
    const etapa = etapaLicencia(
      registro.fechaDesde,
      registro.fechaHasta,
      this.hoy(),
    );
    if (etapa !== 'en-curso') {
      return Promise.resolve({ correos: 0, asignaturas: 0, sinCoordinador: 0 });
    }
    return this.enCola(() => this.enviar((r) => r.id === registro.id));
  }

  /** Fecha de hoy ("YYYY-MM-DD") en la zona horaria configurada. `protected` para poder fijarla en los tests. */
  protected hoy(): string {
    return new Date().toLocaleDateString('sv-SE', {
      timeZone: this.config.notificaciones.zonaHoraria,
    });
  }

  private enCola(tarea: () => Promise<ResumenEnvio>): Promise<ResumenEnvio> {
    const resultado = this.cola.then(tarea, tarea);
    this.cola = resultado.catch(() => undefined);
    return resultado;
  }

  private async enviar(
    incluir: (registro: RegistroJustificacion) => boolean,
  ): Promise<ResumenEnvio> {
    const vigentes = await this.catalogoVigente();
    const carreras = await this.nombresDeCarreras();
    const pendientes: AvisoPendiente[] = (
      await this.repositorio.listar({ estado: 'APROBADA' })
    )
      .filter(incluir)
      .flatMap((registro) =>
        registro.asignaturas
          .filter((asignatura) => !asignatura.notificacion.enviada)
          .map((asignatura) => {
            // Se avisa a quien coordina HOY (si se corrigió el correo en /admin, va al nuevo).
            // Si la asignatura ya no está en el catálogo, se usa la copia guardada al enviar.
            const vigente = vigentes.get(asignatura.codigo);
            return {
              registro,
              asignatura: vigente
                ? {
                    ...asignatura,
                    nombre: vigente.nombre,
                    coordinador: vigente.coordinador,
                    coordinadorEmail: vigente.coordinadorEmail,
                  }
                : asignatura,
            };
          }),
      );

    // Una asignatura sin coordinador/a asignado queda pendiente: se avisa cuando se le asigne uno en /admin.
    const porCoordinador = new Map<string, AvisoPendiente[]>();
    let sinCoordinador = 0;
    for (const aviso of pendientes) {
      const email = aviso.asignatura.coordinadorEmail;
      if (!email) {
        sinCoordinador++;
        continue;
      }
      porCoordinador.set(email, [...(porCoordinador.get(email) ?? []), aviso]);
    }
    if (sinCoordinador) {
      this.logger.warn(`${sinCoordinador} aviso(s) esperan que la asignatura tenga coordinador/a`);
    }

    const resumen: ResumenEnvio = { correos: 0, asignaturas: 0, sinCoordinador };
    for (const [email, avisos] of porCoordinador) {
      try {
        await this.cartero.enviar(this.armarCorreo(email, avisos, carreras));
        resumen.correos++;
        resumen.asignaturas += await this.marcarEnviadas(avisos);
      } catch (error) {
        // Si falla un destinatario, solo SUS asignaturas quedan pendientes para el próximo envío.
        this.logger.error(`No se pudo notificar a ${email}: ${String(error)}`);
      }
    }
    if (resumen.correos) {
      this.logger.log(
        `Notificaciones: ${resumen.correos} correo(s), ${resumen.asignaturas} asignatura(s)`,
      );
    }
    return resumen;
  }

  /** Catálogo actual por código de asignatura. Si no se puede leer (p. ej. API caída), se usan las copias guardadas. */
  private async catalogoVigente(): Promise<Map<string, AsignaturaCatalogo>> {
    try {
      return new Map(
        (await this.asignaturas.listarCatalogo()).map((a) => [a.codigo, a]),
      );
    } catch (error) {
      this.logger.warn(
        `No se pudo leer el catálogo de asignaturas (${String(error)}); se usan los correos guardados`,
      );
      return new Map();
    }
  }

  /**
   * Marca como enviadas solo las asignaturas de este correo. Se relee cada registro antes de guardar
   * porque un mismo registro puede tener asignaturas de varios coordinadores.
   */
  private async marcarEnviadas(avisos: AvisoPendiente[]): Promise<number> {
    const ahora = new Date().toISOString();
    const codigosPorRegistro = new Map<string, string[]>();
    for (const { registro, asignatura } of avisos) {
      codigosPorRegistro.set(registro.id, [
        ...(codigosPorRegistro.get(registro.id) ?? []),
        asignatura.codigo,
      ]);
    }
    let marcadas = 0;
    for (const [id, codigos] of codigosPorRegistro) {
      const actual = await this.repositorio.buscarPorId(id);
      if (!actual) {
        continue;
      }
      await this.repositorio.guardar({
        ...actual,
        asignaturas: actual.asignaturas.map((asignatura) =>
          codigos.includes(asignatura.codigo)
            ? {
                ...asignatura,
                notificacion: { enviada: true, enviadaEn: ahora },
              }
            : asignatura,
        ),
      });
      marcadas += codigos.length;
    }
    return marcadas;
  }

  /** Código → nombre de cada carrera. Si no se puede leer, el correo muestra el código (ENF). */
  private async nombresDeCarreras(): Promise<Map<string, string>> {
    try {
      return new Map(
        (await this.asignaturas.listarCarreras()).map((c) => [c.codigo, c.nombre]),
      );
    } catch {
      return new Map();
    }
  }

  private armarCorreo(
    email: string,
    avisos: AvisoPendiente[],
    carreras: Map<string, string>,
  ): Correo {
    const hoy = this.hoy();
    const ordenados = [...avisos].sort(
      (a, b) =>
        a.registro.fechaDesde.localeCompare(b.registro.fechaDesde) ||
        a.asignatura.codigo.localeCompare(b.asignatura.codigo),
    );
    const lineas = ordenados.map(({ registro: r, asignatura }) => {
      const hasta = r.fechaHasta ?? r.fechaDesde;
      const dias = diasEntre(r.fechaDesde, hasta) + 1;
      const periodo =
        dias > 1
          ? `del ${formatearFecha(r.fechaDesde)} al ${formatearFecha(hasta)} (${dias} días)`
          : `el ${formatearFecha(r.fechaDesde)}`;
      const retroactivo =
        etapaLicencia(r.fechaDesde, r.fechaHasta, hoy) === 'terminada'
          ? ' · AVISO RETROACTIVO (la licencia ya terminó)'
          : '';
      return (
        `• ${r.alumno.nombreCompleto.toLocaleUpperCase('es-CL')} (RUT ${formatearRut(r.alumno.rut)}, ${carreras.get(r.carrera) ?? r.carrera})\n` +
        `  ${asignatura.nombre.toLocaleUpperCase('es-CL')} – Código ${asignatura.codigo}\n` +
        `  Licencia ${periodo} · Folio ${r.id}${retroactivo}`
      );
    });
    const coordinador = ordenados[0]?.asignatura.coordinador ?? '';
    return {
      para: email,
      asunto: `Estudiantes con licencia (${ordenados.length}) – ${formatearFecha(hoy)}`,
      texto:
        `Estimado/a ${coordinador}:\n\n` +
        `Los siguientes estudiantes justificaron su inasistencia por ${ETIQUETA_MOTIVO.CERTIFICADO_MEDICO.toLowerCase()} ` +
        `y el certificado fue validado. Durante los días indicados la licencia cubre la JORNADA COMPLETA: ` +
        `no deben asistir a ninguna actividad académica (clases, talleres ni evaluaciones).\n\n` +
        `${lineas.join('\n\n')}\n\n` +
        `Este correo se envía automáticamente. Por resguardo de datos de salud, no incluye diagnósticos ni certificados.\n`,
    };
  }
}
