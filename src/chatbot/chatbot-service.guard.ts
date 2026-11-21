import { createHash, timingSafeEqual } from 'node:crypto';
import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../config/env.schema.js';
import { ChatSessionService } from './chat-session.service.js';
import {
  chatbotServiceUnauthorized,
  chatSessionInvalid,
} from './chatbot-errors.js';
import type { ChatbotRequest } from './chatbot.types.js';

/**
 * Menggantikan tanda tangan ingress untuk endpoint internal chatbot:
 * `X-Service-Token` membuktikan pemanggil adalah layanan chatbot, sedangkan
 * bearer token sesi chat menentukan tenant dan meja.
 */
@Injectable()
export class ChatbotServiceGuard implements CanActivate {
  private readonly serviceToken: string | undefined;

  constructor(
    config: ConfigService<AppEnv, true>,
    private readonly chatSessions: ChatSessionService,
  ) {
    this.serviceToken = config.get('CHATBOT_SERVICE_TOKEN');
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ChatbotRequest>();
    const expected = this.serviceToken;
    const provided = request.headers['x-service-token'];
    if (
      !expected ||
      typeof provided !== 'string' ||
      !this.safeEqual(provided, expected)
    )
      throw chatbotServiceUnauthorized();

    const match = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '');
    if (!match?.[1]) throw chatSessionInvalid();
    request.chatSession = await this.chatSessions.resolve(match[1]);
    return true;
  }

  private safeEqual(left: string, right: string): boolean {
    const digest = (value: string) =>
      createHash('sha256').update(value).digest();
    return timingSafeEqual(digest(left), digest(right));
  }
}
