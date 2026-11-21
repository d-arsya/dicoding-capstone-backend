import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { setTimeout as delay } from 'node:timers/promises';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { fileTypeFromBuffer } from 'file-type';
import {
  disabledIntegration,
  type IntegrationHealthChecker,
  type IntegrationHealthResult,
} from '../../common/integration/integration-health.types.js';
import type { AppEnv } from '../../config/env.schema.js';

const OBJECT_VISIBILITY_RETRY_DELAYS_MS = [200, 600, 1_200];

export interface PresignedObjectInput {
  key: string;
  contentType?: string;
  contentLength?: number;
  expiresInSeconds?: number;
}

export interface VerifiedObject {
  key: string;
  contentType: string;
  contentLength: number;
}

export interface VerifiedImageObject extends VerifiedObject {
  body: Buffer;
}

@Injectable()
export class S3StorageClient
  implements IntegrationHealthChecker, OnApplicationShutdown
{
  readonly integration = 's3' as const;
  private client: S3Client | undefined;
  private publicClient: S3Client | undefined;

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  onApplicationShutdown(): void {
    this.client?.destroy();
    this.publicClient?.destroy();
    this.client = undefined;
    this.publicClient = undefined;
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
    const client = this.getClient(true);
    const bucket = this.config.get('S3_BUCKET');
    if (!client || !bucket) throw new Error('S3_DISABLED');
    return getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: bucket,
        Key: input.key,
        ContentType: input.contentType,
        ContentLength: input.contentLength,
      }),
      { expiresIn: input.expiresInSeconds ?? 300 },
    );
  }

  async createDownloadUrl(input: PresignedObjectInput): Promise<string> {
    const client = this.getClient(true);
    const bucket = this.config.get('S3_BUCKET');
    if (!client || !bucket) throw new Error('S3_DISABLED');
    return getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: bucket, Key: input.key }),
      { expiresIn: input.expiresInSeconds ?? 300 },
    );
  }

  async verifyWebpObject(
    key: string,
    maxBytes: number,
  ): Promise<VerifiedObject> {
    const verified = await this.downloadVerifiedImage(key, {
      allowedContentTypes: ['image/webp'],
      maxBytes,
    });
    return {
      key: verified.key,
      contentType: verified.contentType,
      contentLength: verified.contentLength,
    };
  }

  async downloadVerifiedImage(
    key: string,
    input: { allowedContentTypes: string[]; maxBytes: number },
  ): Promise<VerifiedImageObject> {
    const client = this.getClient();
    const bucket = this.config.get('S3_BUCKET');
    if (!client || !bucket) throw new Error('S3_DISABLED');

    const head = await this.readVisibleObject(() =>
      client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }), {
        abortSignal: AbortSignal.timeout(5_000),
      }),
    );
    const contentLength = head.ContentLength ?? 0;
    if (contentLength <= 0 || contentLength > input.maxBytes) {
      throw new Error('S3_OBJECT_TOO_LARGE');
    }
    if (
      !head.ContentType ||
      !input.allowedContentTypes.includes(head.ContentType)
    ) {
      throw new Error('S3_CONTENT_TYPE_INVALID');
    }

    const object = await this.readVisibleObject(() =>
      client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), {
        abortSignal: AbortSignal.timeout(5_000),
      }),
    );
    const body = object.Body;
    if (!body || typeof body.transformToByteArray !== 'function') {
      throw new Error('S3_OBJECT_BODY_UNAVAILABLE');
    }
    const imageBody = Buffer.from(await body.transformToByteArray());
    if (imageBody.length <= 0 || imageBody.length > input.maxBytes) {
      throw new Error('S3_OBJECT_TOO_LARGE');
    }
    const detected = await fileTypeFromBuffer(imageBody);
    if (!detected || !input.allowedContentTypes.includes(detected.mime)) {
      throw new Error('S3_MAGIC_BYTES_INVALID');
    }

    return {
      key,
      contentType: detected.mime,
      contentLength,
      body: imageBody,
    };
  }

  async deleteObject(key: string): Promise<void> {
    const client = this.getClient();
    const bucket = this.config.get('S3_BUCKET');
    if (!client || !bucket) return;
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  private async readVisibleObject<T>(operation: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        if (
          !this.isObjectNotVisible(error) ||
          attempt === OBJECT_VISIBILITY_RETRY_DELAYS_MS.length
        ) {
          throw error;
        }
        await delay(OBJECT_VISIBILITY_RETRY_DELAYS_MS[attempt]);
      }
    }
  }

  private isObjectNotVisible(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const candidate = error as {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    };
    return (
      // Some S3-compatible stores return 403 while a new key is not visible yet.
      candidate.$metadata?.httpStatusCode === 403 ||
      candidate.$metadata?.httpStatusCode === 404 ||
      candidate.name === 'NotFound' ||
      candidate.name === 'NoSuchKey'
    );
  }

  private getClient(publicEndpoint = false): S3Client | null {
    if (publicEndpoint && this.publicClient) return this.publicClient;
    if (!publicEndpoint && this.client) return this.client;

    const endpoint = this.config.get('S3_ENDPOINT');
    const region = this.config.get('S3_REGION');
    const accessKey = this.config.get('S3_ACCESS_KEY');
    const secretKey = this.config.get('S3_SECRET_KEY');
    if (!endpoint || !region || !accessKey || !secretKey) return null;

    const resolvedEndpoint = publicEndpoint
      ? (this.config.get('S3_PUBLIC') ?? endpoint)
      : endpoint;
    const client = new S3Client({
      endpoint: resolvedEndpoint,
      region,
      forcePathStyle: this.config.get('S3_FORCE_PATH_STYLE'),
      credentials: {
        accessKeyId: accessKey,
        secretAccessKey: secretKey,
      },
    });
    if (publicEndpoint) this.publicClient = client;
    else this.client = client;
    return client;
  }
}
