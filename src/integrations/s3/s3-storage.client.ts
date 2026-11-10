import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  disabledIntegration,
  type IntegrationHealthChecker,
  type IntegrationHealthResult,
} from '../../common/integration/integration-health.types.js';
import type { AppEnv } from '../../config/env.schema.js';

export interface PresignedObjectInput {
  key: string;
  contentType?: string;
  expiresInSeconds?: number;
}

@Injectable()
export class S3StorageClient
  implements IntegrationHealthChecker, OnApplicationShutdown
{
  readonly integration = 's3' as const;
  private client?: S3Client;

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  onApplicationShutdown(): void {
    this.client?.destroy();
    this.client = undefined;
  }

  async check(): Promise<IntegrationHealthResult> {
    const client = this.getClient();
    const bucket = this.config.get('S3_BUCKET');
    if (!client || !bucket) return disabledIntegration(this.integration);

    const startedAt = Date.now();
    await client.send(new HeadBucketCommand({ Bucket: bucket }), {
      abortSignal: AbortSignal.timeout(5_000),
    });

    return {
      integration: this.integration,
      status: 'up',
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
    };
  }

  async createUploadUrl(input: PresignedObjectInput): Promise<string> {
    const client = this.getClient();
    const bucket = this.config.get('S3_BUCKET');
    if (!client || !bucket) throw new Error('S3_DISABLED');
    return getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: bucket,
        Key: input.key,
        ContentType: input.contentType,
      }),
      { expiresIn: input.expiresInSeconds ?? 300 },
    );
  }

  async createDownloadUrl(input: PresignedObjectInput): Promise<string> {
    const client = this.getClient();
    const bucket = this.config.get('S3_BUCKET');
    if (!client || !bucket) throw new Error('S3_DISABLED');
    return getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: bucket, Key: input.key }),
      { expiresIn: input.expiresInSeconds ?? 300 },
    );
  }

  private getClient(): S3Client | null {
    if (this.client) return this.client;

    const endpoint = this.config.get('S3_ENDPOINT');
    const region = this.config.get('S3_REGION');
    const accessKey = this.config.get('S3_ACCESS_KEY');
    const secretKey = this.config.get('S3_SECRET_KEY');
    if (!endpoint || !region || !accessKey || !secretKey) return null;

    this.client = new S3Client({
      endpoint,
      region,
      forcePathStyle: this.config.get('S3_FORCE_PATH_STYLE'),
      credentials: {
        accessKeyId: accessKey,
        secretAccessKey: secretKey,
      },
    });
    return this.client;
  }
}
