import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import {
  disabledIntegration,
  type IntegrationHealthChecker,
  type IntegrationHealthResult,
} from '../../common/integration/integration-health.types.js';
import type { AppEnv } from '../../config/env.schema.js';
import {
  EmailRecipientResolver,
  type EmailMessage,
} from './email-recipient.resolver.js';

@Injectable()
export class SmtpMailer
  implements IntegrationHealthChecker, OnApplicationShutdown
{
  readonly integration = 'smtp' as const;
  private transporter?: Transporter;

  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly recipientResolver: EmailRecipientResolver,
  ) {}

  onApplicationShutdown(): void {
    this.transporter?.close();
    this.transporter = undefined;
  }

  async check(): Promise<IntegrationHealthResult> {
    if (!this.config.get('SMTP_HOST')) {
      return disabledIntegration(this.integration);
    }

    const startedAt = Date.now();
    await this.getTransporter().verify();

    return {
      integration: this.integration,
      status: 'up',
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
    };
  }

  async send(message: EmailMessage): Promise<void> {
    const fromName = this.config.get('SMTP_FROM_NAME');
    const fromAddress = this.config.get('SMTP_FROM_ADDRESS');
    if (!fromName || !fromAddress) throw new Error('SMTP_DISABLED');

    const redirectedMessage = this.recipientResolver.resolve(
      message,
      this.config.get('DUMP_EMAIL'),
    );
    await this.getTransporter().sendMail({
      ...redirectedMessage,
      from: redirectedMessage.from ?? `${fromName} <${fromAddress}>`,
    });
  }

  private getTransporter(): Transporter {
    if (!this.transporter) {
      const host = this.config.get('SMTP_HOST');
      const port = this.config.get('SMTP_PORT');
      if (!host || !port) throw new Error('SMTP_DISABLED');

      const username = this.config.get('SMTP_USERNAME');
      const password = this.config.get('SMTP_PASSWORD');
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: this.config.get('SMTP_SECURE') ?? port === 465,
        auth:
          username && password ? { user: username, pass: password } : undefined,
        connectionTimeout: 5_000,
        greetingTimeout: 5_000,
        socketTimeout: 5_000,
      });
    }

    return this.transporter;
  }
}
