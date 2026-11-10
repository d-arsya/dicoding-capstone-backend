import { Module } from '@nestjs/common';
import { IntegrationHealthService } from '../common/integration/integration-health.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { CentrifugoClient } from './centrifugo/centrifugo.client.js';
import { DatabaseHealthClient } from './database/database-health.client.js';
import { S3StorageClient } from './s3/s3-storage.client.js';
import { SmtpMailer } from './smtp/smtp.mailer.js';
import { EmailRecipientResolver } from './smtp/email-recipient.resolver.js';
import { WahaStatusClient } from './waha/waha-status.client.js';

@Module({
  imports: [DatabaseModule],
  providers: [
    DatabaseHealthClient,
    CentrifugoClient,
    S3StorageClient,
    SmtpMailer,
    EmailRecipientResolver,
    WahaStatusClient,
    {
      provide: IntegrationHealthService,
      useFactory: (
        database: DatabaseHealthClient,
        centrifugo: CentrifugoClient,
        s3: S3StorageClient,
        smtp: SmtpMailer,
        waha: WahaStatusClient,
      ) => new IntegrationHealthService([database, centrifugo, s3, smtp, waha]),
      inject: [
        DatabaseHealthClient,
        CentrifugoClient,
        S3StorageClient,
        SmtpMailer,
        WahaStatusClient,
      ],
    },
  ],
  exports: [
    IntegrationHealthService,
    DatabaseHealthClient,
    CentrifugoClient,
    S3StorageClient,
    SmtpMailer,
    EmailRecipientResolver,
    WahaStatusClient,
  ],
})
export class IntegrationModule {}
