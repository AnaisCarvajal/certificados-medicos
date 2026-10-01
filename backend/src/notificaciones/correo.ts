import { Logger } from '@nestjs/common';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Configuracion } from '../config/configuracion';

export interface Correo {
  para: string;
  asunto: string;
  texto: string;
  html?: string;
}

/**
 * Envío de correos. En local (sin SMTP_HOST) se escriben en `data/outbox/` para poder revisarlos;
 * en producción se configura SMTP (Office 365 institucional, Gmail, SendGrid…) solo con variables de entorno.
 */
export abstract class Cartero {
  abstract enviar(correo: Correo): Promise<void>;
}

export class CarpetaCartero extends Cartero {
  private readonly logger = new Logger('Correo (modo local)');

  constructor(private readonly carpeta: string) {
    super();
  }

  async enviar(correo: Correo): Promise<void> {
    await mkdir(this.carpeta, { recursive: true });
    const nombre = `${new Date().toISOString().replace(/[:.]/g, '-')}_${correo.para.replace(/[^\w.@-]/g, '_')}.txt`;
    const contenido = `Para: ${correo.para}\nAsunto: ${correo.asunto}\n\n${correo.texto}\n`;
    await writeFile(join(this.carpeta, nombre), contenido, 'utf8');
    this.logger.log(
      `Correo para ${correo.para} guardado en ${join(this.carpeta, nombre)}`,
    );
  }
}

export class SmtpCartero extends Cartero {
  private transporte?: Promise<import('nodemailer').Transporter>;

  constructor(private readonly config: Configuracion['correo']) {
    super();
  }

  async enviar(correo: Correo): Promise<void> {
    const transporte = await this.obtenerTransporte();
    await transporte.sendMail({
      from: this.config.remitente,
      to: correo.para,
      subject: correo.asunto,
      text: correo.texto,
      html: correo.html,
    });
  }

  private obtenerTransporte() {
    this.transporte ??= import('nodemailer').then((nodemailer) =>
      nodemailer.createTransport({
        host: this.config.smtpHost,
        port: this.config.smtpPort,
        secure: this.config.smtpSeguro,
        auth: this.config.smtpUsuario
          ? { user: this.config.smtpUsuario, pass: this.config.smtpClave }
          : undefined,
      }),
    );
    return this.transporte;
  }
}
