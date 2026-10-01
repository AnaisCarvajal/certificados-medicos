import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { CronJob } from 'cron';
import { CONFIGURACION, type Configuracion } from '../config/configuracion';
import {
  ETIQUETA_MOTIVO,
  type RegistroJustificacion,
  formatearFecha,
  formatearRut,
} from '../contrato';
import { JustificacionesRepositorio } from '../justificaciones/justificaciones.repositorio';
import { Cartero, type Correo } from './correo';

/**
 * Todos los días a las 08:00 (hora de Chile, configurable) envía a cada coordinador/a un correo con los
 * estudiantes cuyas justificaciones fueron APROBADAS y aún no se habían notificado.
 * El correo NO incluye diagnóstico ni el certificado.
 */
@Injectable()
export class NotificacionesService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NotificacionesService.name);
  private tarea?: CronJob;
  private enCurso?: Promise<{ correos: number; justificaciones: number }>;

  constructor(
    @Inject(CONFIGURACION) private readonly config: Configuracion,
    private readonly repositorio: JustificacionesRepositorio,
    private readonly cartero: Cartero,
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
    this.logger.log(
      `Notificaciones programadas: "${cron}" (${zonaHoraria}). Próxima: ${this.tarea.nextDate().toISO()}`,
    );
  }

  onApplicationShutdown(): void {
    void this.tarea?.stop();
  }

  /** También se puede llamar a mano: POST /api/admin/notificaciones/enviar */
  enviarPendientes(): Promise<{ correos: number; justificaciones: number }> {
    // Evita dos envíos simultáneos (cron + llamada manual).
    this.enCurso ??= this.enviar().finally(() => (this.enCurso = undefined));
    return this.enCurso;
  }

  private async enviar(): Promise<{
    correos: number;
    justificaciones: number;
  }> {
    const pendientes = (
      await this.repositorio.listar({ estado: 'APROBADA' })
    ).filter((r) => !r.notificacion.enviada);
    const porCoordinador = new Map<string, RegistroJustificacion[]>();
    for (const registro of pendientes) {
      const email = registro.asignatura.coordinadorEmail;
      porCoordinador.set(email, [
        ...(porCoordinador.get(email) ?? []),
        registro,
      ]);
    }

    let correos = 0;
    let justificaciones = 0;
    for (const [email, registros] of porCoordinador) {
      try {
        await this.cartero.enviar(this.armarCorreo(email, registros));
        correos++;
        const ahora = new Date().toISOString();
        for (const registro of registros) {
          await this.repositorio.guardar({
            ...registro,
            notificacion: { enviada: true, enviadaEn: ahora },
          });
          justificaciones++;
        }
      } catch (error) {
        // Si falla un destinatario, sus registros quedan pendientes para el próximo envío.
        this.logger.error(`No se pudo notificar a ${email}: ${String(error)}`);
      }
    }
    this.logger.log(
      `Notificaciones: ${correos} correo(s), ${justificaciones} justificación(es)`,
    );
    return { correos, justificaciones };
  }

  private armarCorreo(
    email: string,
    registros: RegistroJustificacion[],
  ): Correo {
    const ordenados = [...registros].sort(
      (a, b) =>
        a.fechaDesde.localeCompare(b.fechaDesde) ||
        a.asignatura.nrc.localeCompare(b.asignatura.nrc),
    );
    const lineas = ordenados.map((r) => {
      const fechas =
        r.fechaHasta && r.fechaHasta !== r.fechaDesde
          ? `del ${formatearFecha(r.fechaDesde)} al ${formatearFecha(r.fechaHasta)}`
          : `el ${formatearFecha(r.fechaDesde)}`;
      return (
        `• ${r.alumno.nombreCompleto.toLocaleUpperCase('es-CL')} (RUT ${formatearRut(r.alumno.rut)}, ${r.carrera})\n` +
        `  ${r.asignatura.nombre.toLocaleUpperCase('es-CL')} – NRC ${r.asignatura.nrc} – ${r.tipoActividad}\n` +
        `  Inasistencia ${fechas} · Folio ${r.id}`
      );
    });
    const coordinador = ordenados[0]?.asignatura.coordinador ?? '';
    const hoy = formatearFecha(
      new Date().toLocaleDateString('sv-SE', {
        timeZone: this.config.notificaciones.zonaHoraria,
      }),
    );
    return {
      para: email,
      asunto: `Inasistencias justificadas (${ordenados.length}) – ${hoy}`,
      texto:
        `Estimado/a ${coordinador}:\n\n` +
        `Los siguientes estudiantes justificaron su inasistencia con ${ETIQUETA_MOTIVO.CERTIFICADO_MEDICO.toLowerCase()}, ` +
        `y el certificado fue validado:\n\n` +
        `${lineas.join('\n\n')}\n\n` +
        `Este correo se envía automáticamente. Por resguardo de datos de salud, no incluye diagnósticos ni certificados.\n`,
    };
  }
}
