import { createHash, timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../config/env.schema.js';
import { ChatSessionService } from './chat-session.service.js';
import type { ChatbotRequest } from './chatbot.types.js';

/**
 * Menggantikan tanda tangan ingress untuk endpoint internal chatbot:
 * `X-Service-Token` membuktikan pemanggil adalah layanan chatbot, sedangkan
 * bearer token sesi chat menentukan tenant dan meja.
 */
@Injectable()
export class ChatbotServiceGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly chatSessions: ChatSessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ChatbotRequest>();
    const expected = this.config.get('CHATBOT_SERVICE_TOKEN');
    const provided = request.headers['x-service-token'];
    if (
      !expected ||
      typeof provided !== 'string' ||
      !this.safeEqual(provided, expected)
    )
      throw new UnauthorizedException({
        code: 'CHATBOT_SERVICE_UNAUTHORIZED',
        message: 'Layanan chatbot tidak terautentikasi',
      });

    const match = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '');
    if (!match?.[1])
      throw new UnauthorizedException({
        code: 'CHAT_SESSION_INVALID',
        message: 'Sesi chat tidak valid',
      });
    request.chatSession = await this.chatSessions.resolve(match[1]);
    return true;
  }

  private safeEqual(left: string, right: string): boolean {
    const digest = (value: string) =>
      createHash('sha256').update(value).digest();
    return timingSafeEqual(digest(left), digest(right));
  }
}
