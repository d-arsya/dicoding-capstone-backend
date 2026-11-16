import { createHash, randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import type { AppEnv } from '../config/env.schema.js';
import {
  RestaurantConfigEntity,
  TenantStatus,
} from '../restaurant/entities/restaurant-config.entity.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { RestaurantTableEntity } from '../tables/entities/restaurant-table.entity.js';
import {
  chatSessionClaimsSchema,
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

/** Versi QR meja: berubah saat token QR dirotasi sehingga token chat lama ikut mati. */
export function qrTokenVersion(qrToken: string): string {
  return createHash('sha256').update(qrToken).digest('hex').slice(0, 16);
}

@Injectable()
export class ChatSessionService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppEnv, true>,
    private readonly restaurantService: RestaurantService,
  ) {}

  async issue(tableToken: string, input: ChatSessionCreateInput) {
    const { privateKey, chatbotUrl } = this.signingConfig();
    const table = await this.dataSource
      .getRepository(RestaurantTableEntity)
      .findOne({ where: { qrToken: tableToken, isActive: true } });
    if (!table)
      throw new NotFoundException({
        code: 'TABLE_NOT_FOUND',
        message: 'Table not found',
      });
    const tenant = await this.restaurantService.getConfigEntity(table.tenantId);
    if (!tenant.chatbotEnabled)
      throw new ForbiddenException({
        code: 'CHATBOT_DISABLED',
        message: 'Chatbot tidak aktif untuk restoran ini',
      });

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
        expiresIn: this.config.get('CHAT_SESSION_TTL_SECONDS'),
      },
    );
    const { exp } = this.jwt.decode<{ exp: number }>(token);
    return {
      token,
      sessionId,
      expiresAt: new Date(exp * 1000).toISOString(),
      chatbotUrl,
    };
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
      throw this.revoked();
    const tenant = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOneBy({ id: claims.tid });
    if (
      !tenant ||
      tenant.status !== TenantStatus.ACTIVE ||
      !tenant.chatbotEnabled
    )
      throw this.revoked();
    return { sessionId: claims.sub, tenant, table };
  }

  async verify(
    token: string,
    options: { ignoreExpiration?: boolean } = {},
  ): Promise<ChatSessionClaims> {
    const publicKey = this.config.get('CHAT_SESSION_PUBLIC_KEY');
    if (!publicKey) throw this.notConfigured();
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
        throw new UnauthorizedException({
          code: 'CHAT_SESSION_EXPIRED',
          message: 'Sesi chat sudah kedaluwarsa',
        });
      throw this.invalid();
    }
    const claims = chatSessionClaimsSchema.safeParse(payload);
    if (!claims.success) throw this.invalid();
    return claims.data;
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

  private signingConfig() {
    const privateKey = this.config.get('CHAT_SESSION_PRIVATE_KEY');
    const chatbotUrl = this.config.get('CHATBOT_URL');
    if (!privateKey || !chatbotUrl) throw this.notConfigured();
    return { privateKey, chatbotUrl };
  }

  private notConfigured(): ServiceUnavailableException {
    return new ServiceUnavailableException({
      code: 'CHATBOT_NOT_CONFIGURED',
      message: 'Chatbot belum dikonfigurasi',
    });
  }

  private invalid(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'CHAT_SESSION_INVALID',
      message: 'Sesi chat tidak valid',
    });
  }

  private revoked(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'CHAT_SESSION_REVOKED',
      message: 'Sesi chat tidak berlaku lagi',
    });
  }
}
