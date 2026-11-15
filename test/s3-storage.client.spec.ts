import { S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { S3StorageClient } from '../src/integrations/s3/s3-storage.client.js';

describe('S3StorageClient', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('retries a newly uploaded image until it becomes visible', async () => {
    const image = await sharp({
      create: {
        width: 2,
        height: 2,
        channels: 3,
        background: '#ffffff',
      },
    })
      .jpeg()
      .toBuffer();
    const notVisible = Object.assign(new Error('UnknownError'), {
      name: 'Unknown',
      $metadata: { httpStatusCode: 403 },
    });
    const send = vi
      .spyOn(S3Client.prototype, 'send')
      .mockRejectedValueOnce(notVisible)
      .mockResolvedValueOnce({
        ContentLength: image.length,
        ContentType: 'image/jpeg',
      } as never)
      .mockResolvedValueOnce({
        Body: {
          transformToByteArray: async () => image,
        },
      } as never);
    const values: Record<string, unknown> = {
      S3_ENDPOINT: 'http://s3.example.test',
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'test-bucket',
      S3_ACCESS_KEY: 'test-access-key',
      S3_SECRET_KEY: 'test-secret-key',
      S3_FORCE_PATH_STYLE: true,
    };
    const storage = new S3StorageClient({
      get: (key: string) => values[key],
    } as never);

    vi.useFakeTimers();
    const resultPromise = storage.downloadVerifiedImage('test/image.jpg', {
      allowedContentTypes: ['image/jpeg'],
      maxBytes: 1024 * 1024,
    });
    await vi.runAllTimersAsync();

    await expect(resultPromise).resolves.toMatchObject({
      key: 'test/image.jpg',
      contentType: 'image/jpeg',
      contentLength: image.length,
    });
    expect(send).toHaveBeenCalledTimes(3);
    storage.onApplicationShutdown();
  });
});
