import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import { DataSource } from 'typeorm';
import type { AppEnv } from '../config/env.schema.js';
import {
  RestaurantConfigEntity,
  TenantStatus,
} from '../restaurant/entities/restaurant-config.entity.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { RestaurantTableEntity } from '../tables/entities/restaurant-table.entity.js';
import {
  chatbotDisabled,
  chatbotNotConfigured,
  chatbotUpstreamUnavailable,
  chatSessionExpired,
  chatSessionInvalid,
  chatSessionRevoked,
  tableNotFound,
} from './chatbot-errors.js';
import {
  chatSessionClaimsSchema,
  type ChatMessageInput,
  type ChatSessionCreateInput,
} from './chatbot.schemas.js';
import {
  CHAT_SESSION_AUDIENCE,
  CHAT_SESSION_ISSUER,
  type ChatSession,
  type ChatSessionClaims,
} from './chatbot.types.js';

/** Token lama masih boleh dipakai memperpanjang sesi sampai 12 jam setelah kedaluwarsa. */
const RENEWAL_GRACE_SECONDS = 12 * 60 * 60;
const CLOCK_TOLERANCE_SECONDS = 30;

/** Batas menunggu header respons layanan chatbot (konteks Nest + penyimpanan, sebelum stream). */
const CHAT_UPSTREAM_HEADER_TIMEOUT_MS = 15_000;
/** Layanan chatbot mengirim heartbeat tiap 15 detik; 45 detik tanpa chunk berarti macet. */
const CHAT_STREAM_IDLE_TIMEOUT_MS = 45_000;
const CHAT_HISTORY_TIMEOUT_MS = 5_000;

/** Versi QR meja: berubah saat token QR dirotasi sehingga token chat lama ikut mati. */
export function qrTokenVersion(qrToken: string): string {
  return createHash('sha256').update(qrToken).digest('hex').slice(0, 16);
}

@Injectable()
export class ChatSessionService {
  private readonly privateKey: string | undefined;
  private readonly publicKey: string | undefined;
  private readonly chatbotUrl: string | undefined;
  private readonly ttlSeconds: number;

  constructor(
    private readonly dataSource: DataSource,
    private readonly jwt: JwtService,
    config: ConfigService<AppEnv, true>,
    private readonly restaurantService: RestaurantService,
  ) {
    this.privateKey = config.get('CHAT_SESSION_PRIVATE_KEY');
    this.publicKey = config.get('CHAT_SESSION_PUBLIC_KEY');
    this.chatbotUrl = config.get('CHATBOT_URL');
    this.ttlSeconds = config.get('CHAT_SESSION_TTL_SECONDS');
  }

  async issue(tableToken: string, input: ChatSessionCreateInput) {
    const { privateKey, chatbotUrl } = this;
    if (!privateKey || !chatbotUrl) throw chatbotNotConfigured();
    const table = await this.dataSource
      .getRepository(RestaurantTableEntity)
      .findOne({ where: { qrToken: tableToken, isActive: true } });
    if (!table) throw tableNotFound();
    const tenant = await this.restaurantService.getConfigEntity(table.tenantId);
    if (!tenant.chatbotEnabled) throw chatbotDisabled();

    const qtv = qrTokenVersion(table.qrToken);
    const sessionId =
      (input.previousToken &&
        (await this.renewableSessionId(input.previousToken, table, qtv))) ||
      randomUUID();
    const token = await this.jwt.signAsync(
      { sub: sessionId, tid: table.tenantId, tbl: table.id, qtv },
      {
        algorithm: 'ES256',
        privateKey,
        issuer: CHAT_SESSION_ISSUER,
        audience: CHAT_SESSION_AUDIENCE,
        expiresIn: this.ttlSeconds,
      },
    );
    const { exp } = this.jwt.decode<{ exp: number }>(token);
    return {
      token,
      sessionId,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  async fetchHistory(tableToken: string, authHeader: string | undefined) {
    const match = /^Bearer (\S+)$/.exec(authHeader ?? '');
    if (!match?.[1]) throw chatSessionInvalid();
    const token = match[1];
    const session = await this.resolve(token);
    if (session.table.qrToken !== tableToken) throw chatSessionRevoked();

    const { chatbotUrl } = this;
    if (!chatbotUrl) throw chatbotNotConfigured();

    let response: globalThis.Response;
    try {
      response = await fetch(new URL('/v1/chat/history', chatbotUrl), {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(CHAT_HISTORY_TIMEOUT_MS),
      });
    } catch {
      throw chatbotUpstreamUnavailable();
    }

    if (!response.ok) {
      if (response.status === 401) throw chatSessionInvalid();
      if (response.status === 403) throw chatbotDisabled();
      throw chatbotUpstreamUnavailable();
    }

    return (await response.json()) as { pesan: unknown[] };
  }

  async streamMessage(
    tableToken: string,
    authHeader: string | undefined,
    input: ChatMessageInput,
    req: Request,
    res: Response,
  ): Promise<void> {
    const match = /^Bearer (\S+)$/.exec(authHeader ?? '');
    if (!match?.[1]) throw chatSessionInvalid();
    const token = match[1];
    const session = await this.resolve(token);
    if (session.table.qrToken !== tableToken) throw chatSessionRevoked();

    const { chatbotUrl } = this;
    if (!chatbotUrl) throw chatbotNotConfigured();

    const abortController = new AbortController();
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    req.on('close', onClientClose);

    let timedOut = false;
    const onTimeout = () => {
      timedOut = true;
      abortController.abort();
    };
    // Satu timer untuk dua tahap: menunggu header, lalu jeda antar-chunk saat stream berjalan.
    let timer = setTimeout(onTimeout, CHAT_UPSTREAM_HEADER_TIMEOUT_MS);

    let upstreamResponse: globalThis.Response;
    try {
      upstreamResponse = await fetch(new URL('/v1/chat/messages', chatbotUrl), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(input),
        signal: abortController.signal,
      });
    } catch {
      clearTimeout(timer);
      req.off('close', onClientClose);
      if (abortController.signal.aborted && !timedOut) return;
      throw chatbotUpstreamUnavailable();
    }
    clearTimeout(timer);

    if (!upstreamResponse.ok || !upstreamResponse.body) {
      req.off('close', onClientClose);
      const contentType = upstreamResponse.headers.get('content-type') ?? '';
      const errorText = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      if (contentType.includes('application/json')) {
        res.setHeader('Content-Type', 'application/json');
      }
      res.send(errorText);
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    timer = setTimeout(onTimeout, CHAT_STREAM_IDLE_TIMEOUT_MS);
    try {
      for await (const chunk of upstreamResponse.body) {
        if (res.writableEnded) break;
        timer.refresh();
        res.write(chunk);
      }
    } catch {
      // Stream aborted, timed out while idle, or client closed
    } finally {
      clearTimeout(timer);
      req.off('close', onClientClose);
      if (!res.writableEnded) {
        res.end();
      }
    }
  }

  /**
   * Memverifikasi token lalu memastikan meja, versi QR, tenant, dan saklar
   * chatbot masih berlaku. Tenant hanya berasal dari klaim yang ditandatangani.
   */
  async resolve(token: string): Promise<ChatSession> {
    const claims = await this.verify(token);
    const table = await this.dataSource
      .getRepository(RestaurantTableEntity)
      .findOne({
        where: { id: claims.tbl, tenantId: claims.tid, isActive: true },
      });
    if (!table || qrTokenVersion(table.qrToken) !== claims.qtv)
      throw chatSessionRevoked();
    const tenant = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOneBy({ id: claims.tid });
    if (
      !tenant ||
      tenant.status !== TenantStatus.ACTIVE ||
      !tenant.chatbotEnabled
    )
      throw chatSessionRevoked();
    return { sessionId: claims.sub, tenant, table };
  }

  async verify(
    token: string,
    options: { ignoreExpiration?: boolean } = {},
  ): Promise<ChatSessionClaims> {
    const { publicKey } = this;
    if (!publicKey) throw chatbotNotConfigured();
    let payload: unknown;
    try {
      payload = await this.jwt.verifyAsync(token, {
        publicKey,
        algorithms: ['ES256'],
        issuer: CHAT_SESSION_ISSUER,
        audience: CHAT_SESSION_AUDIENCE,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        ignoreExpiration: options.ignoreExpiration ?? false,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError')
        throw chatSessionExpired();
      throw chatSessionInvalid();
    }
    const claims = chatSessionClaimsSchema.safeParse(payload);
    if (!claims.success) throw chatSessionInvalid();
    return claims.data;
  }

  /**
   * Id sesi chat untuk atribusi pesanan (kontrak-chatbot.md 3.5), memakai aturan
   * yang sama dengan perpanjangan: token boleh kedaluwarsa sampai 12 jam, tetapi
   * harus milik meja dan versi QR ini. `null` bila tidak lolos atau chatbot belum
   * dikonfigurasi; pemanggil tidak boleh menggagalkan pesanan karenanya.
   */
  async attributableSessionId(
    token: string,
    table: RestaurantTableEntity,
  ): Promise<string | null> {
    if (!this.publicKey) return null;
    return this.renewableSessionId(token, table, qrTokenVersion(table.qrToken));
  }

  private async renewableSessionId(
    previousToken: string,
    table: RestaurantTableEntity,
    qtv: string,
  ): Promise<string | null> {
    let claims: ChatSessionClaims;
    try {
      claims = await this.verify(previousToken, { ignoreExpiration: true });
    } catch {
      return null;
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (claims.exp + RENEWAL_GRACE_SECONDS < nowSeconds) return null;
    if (
      claims.tid !== table.tenantId ||
      claims.tbl !== table.id ||
      claims.qtv !== qtv
    )
      return null;
    return claims.sub;
  }
}
