import { Module } from '@nestjs/common';
import { IntegrationHealthService } from '../common/integration/integration-health.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { BrevoMailer } from './brevo/brevo.mailer.js';
import { EmailRecipientResolver } from './brevo/email-recipient.resolver.js';
import { CentrifugoClient } from './centrifugo/centrifugo.client.js';
import { DatabaseHealthClient } from './database/database-health.client.js';
import { S3StorageClient } from './s3/s3-storage.client.js';
import { SentimentClient } from './sentiment/sentiment.client.js';
import { WahaStatusClient } from './waha/waha-status.client.js';
import { AiHealthClient } from './ai/ai-health.client.js';
import { MidtransClient } from './midtrans/midtrans.client.js';
import { OutboxService } from './outbox.service.js';

@Module({
  imports: [DatabaseModule],
  providers: [
    DatabaseHealthClient,
    BrevoMailer,
    CentrifugoClient,
    S3StorageClient,
    SentimentClient,
    MidtransClient,
    EmailRecipientResolver,
    WahaStatusClient,
    AiHealthClient,
    OutboxService,
    {
      provide: IntegrationHealthService,
      useFactory: (
        database: DatabaseHealthClient,
        brevo: BrevoMailer,
        centrifugo: CentrifugoClient,
        s3: S3StorageClient,
        waha: WahaStatusClient,
        ai: AiHealthClient,
      ) =>
        new IntegrationHealthService([
          database,
          brevo,
          centrifugo,
          s3,
          waha,
          ai,
        ]),
      inject: [
        DatabaseHealthClient,
        BrevoMailer,
        CentrifugoClient,
        S3StorageClient,
        WahaStatusClient,
        AiHealthClient,
      ],
    },
  ],
  exports: [
    IntegrationHealthService,
    DatabaseHealthClient,
    BrevoMailer,
    CentrifugoClient,
    S3StorageClient,
    SentimentClient,
    MidtransClient,
    EmailRecipientResolver,
    WahaStatusClient,
    AiHealthClient,
    OutboxService,
  ],
})
export class IntegrationModule {}
