import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module.js';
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

export default async function handler(req: Request, res: Response) {
  const server = await bootstrapServer();
  server(req, res);
}

