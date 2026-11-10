import { BrevoClient } from '@getbrevo/brevo';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
export class BrevoMailer implements IntegrationHealthChecker {
  readonly integration = 'brevo' as const;
  private client?: BrevoClient;

  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly recipientResolver: EmailRecipientResolver,
  ) {}

  async check(): Promise<IntegrationHealthResult> {
    if (!this.config.get('BREVO_API_KEY')) {
      return disabledIntegration(this.integration);
    }

    const startedAt = Date.now();
    await this.getClient().transactionalEmails.getAggregatedSmtpReport(
      undefined,
      { timeoutInSeconds: 5, maxRetries: 0 },
    );

    return {
      integration: this.integration,
      status: 'up',
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
    };
  }

  async send(message: EmailMessage): Promise<void> {
    const fromName = this.config.get('BREVO_FROM_NAME');
    const fromAddress = this.config.get('BREVO_FROM_ADDRESS');
    if (!fromName || !fromAddress) throw new Error('BREVO_DISABLED');

    const resolved = this.recipientResolver.resolve(
      message,
      this.config.get('DUMP_EMAIL'),
    );
    await this.getClient().transactionalEmails.sendTransacEmail(
      {
        ...resolved,
        sender: { name: fromName, email: fromAddress },
      },
      { timeoutInSeconds: 5, maxRetries: 0 },
    );
  }

  private getClient(): BrevoClient {
    if (this.client) return this.client;

    const apiKey = this.config.get('BREVO_API_KEY');
    if (!apiKey) throw new Error('BREVO_DISABLED');

    this.client = new BrevoClient({
      apiKey,
      timeoutInSeconds: 5,
      maxRetries: 0,
    });
    return this.client;
  }
}
