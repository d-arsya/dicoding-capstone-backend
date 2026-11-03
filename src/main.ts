import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import type { Request, Response } from 'express';

let cachedHandler: ((req: Request, res: Response) => void) | undefined;

async function bootstrapServer(): Promise<(req: Request, res: Response) => void> {
  if (!cachedHandler) {
    const app = await NestFactory.create(AppModule);
    await app.init();
    cachedHandler = app.getHttpAdapter().getInstance();
  }
  return cachedHandler!;
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 4050);
}
// Vercel / serverless dual mode
if (!process.env.VERCEL) {
  await bootstrap();
}

export default async function handler(req: Request, res: Response) {
  const server = await bootstrapServer();
  server(req, res);
}
