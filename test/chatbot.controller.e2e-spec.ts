import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatSessionService } from '../src/chatbot/chat-session.service.js';
import { ChatbotServiceGuard } from '../src/chatbot/chatbot-service.guard.js';
import {
  InternalChatbotController,
  PublicChatSessionController,
} from '../src/chatbot/chatbot.controller.js';
import { ChatbotService } from '../src/chatbot/chatbot.service.js';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';

const TABLE_TOKEN = 'table-token'.padEnd(48, 't');
const SERVICE_TOKEN = 'chatbot-service-token-0123456789abcdef';

describe('chatbot controllers (HTTP)', () => {
  let application: INestApplication;
  const chatSessions = { issue: vi.fn(), resolve: vi.fn() };
  const chatbotService = { getContext: vi.fn() };

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [PublicChatSessionController, InternalChatbotController],
      providers: [
        ChatbotServiceGuard,
        { provide: ChatSessionService, useValue: chatSessions },
        { provide: ChatbotService, useValue: chatbotService },
        {
          provide: ConfigService,
          useValue: { get: () => SERVICE_TOKEN },
        },
      ],
    }).compile();
    application = module.createNestApplication();
    application.useGlobalPipes(new StandardSchemaValidationPipe());
    application.useGlobalInterceptors(new ApiResponseInterceptor());
    application.useGlobalFilters(new ApiExceptionFilter());
    chatSessions.issue.mockResolvedValue({
      token: 'jwt',
      sessionId: 'session',
      expiresAt: '2026-11-16T12:00:00.000Z',
      chatbotUrl: 'https://chat.tumbass.my.id',
    });
    chatSessions.resolve.mockResolvedValue({ sessionId: 'session' });
    chatbotService.getContext.mockResolvedValue({ bestSellers: [] });
    await application.init();
  });

  afterEach(async () => {
    await application.close();
    vi.clearAllMocks();
  });

  it('issues a session without a request body', async () => {
    const response = await request(application.getHttpServer()).post(
      `/public/tables/${TABLE_TOKEN}/chat-sessions`,
    );

    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data.chatbotUrl).toBe('https://chat.tumbass.my.id');
    expect(chatSessions.issue).toHaveBeenCalledWith(TABLE_TOKEN, {});
  });

  it('forwards the previous token for renewal', async () => {
    await request(application.getHttpServer())
      .post(`/public/tables/${TABLE_TOKEN}/chat-sessions`)
      .send({ previousToken: 'old-jwt' });

    expect(chatSessions.issue).toHaveBeenCalledWith(TABLE_TOKEN, {
      previousToken: 'old-jwt',
    });
  });

  it('rejects malformed table tokens before touching the service', async () => {
    const response = await request(application.getHttpServer()).post(
      '/public/tables/short/chat-sessions',
    );

    expect(response.status).toBe(400);
    expect(chatSessions.issue).not.toHaveBeenCalled();
  });

  it('guards the internal context endpoint with the service token', async () => {
    const response = await request(application.getHttpServer())
      .get('/internal/chatbot/context')
      .set('Authorization', 'Bearer jwt');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('CHATBOT_SERVICE_UNAUTHORIZED');
    expect(chatbotService.getContext).not.toHaveBeenCalled();
  });

  it('returns the context for the resolved session', async () => {
    const response = await request(application.getHttpServer())
      .get('/internal/chatbot/context')
      .set('X-Service-Token', SERVICE_TOKEN)
      .set('Authorization', 'Bearer jwt');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(chatSessions.resolve).toHaveBeenCalledWith('jwt');
    expect(chatbotService.getContext).toHaveBeenCalledWith({
      sessionId: 'session',
    });
  });
});
