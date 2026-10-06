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

/**
 * Envío por la API HTTP de Brevo (https://api.brevo.com). Sirve en servidores que bloquean el SMTP
 * (el plan gratuito de Render bloquea los puertos 25, 465 y 587). El remitente de MAIL_FROM debe
 * estar verificado en la cuenta de Brevo.
 */
export class BrevoCartero extends Cartero {
  private readonly remitente: { name?: string; email: string };

  constructor(
    private readonly apiKey: string,
    remitente: string,
  ) {
    super();
    this.remitente = separarRemitente(remitente);
  }

  async enviar(correo: Correo): Promise<void> {
    const respuesta = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': this.apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: this.remitente,
        to: [{ email: correo.para }],
        subject: correo.asunto,
        textContent: correo.texto,
        ...(correo.html ? { htmlContent: correo.html } : {}),
      }),
    });
    if (!respuesta.ok) {
      throw new Error(
        `Brevo respondió ${respuesta.status}: ${(await respuesta.text()).slice(0, 300)}`,
      );
    }
  }
}

/** "Justificaciones EIC <no-responder@ucn.cl>" → { name: 'Justificaciones EIC', email: 'no-responder@ucn.cl' } */
export function separarRemitente(valor: string): {
  name?: string;
  email: string;
} {
  const coincidencia = /^\s*(.*?)\s*<\s*([^>]+?)\s*>\s*$/.exec(valor);
  if (!coincidencia) {
    return { email: valor.trim() };
  }
  const [, nombre, email] = coincidencia;
  return nombre ? { name: nombre.replace(/^"|"$/g, ''), email } : { email };
}
