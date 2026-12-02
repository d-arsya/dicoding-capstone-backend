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
import { ComplaintsService } from '../src/complaints/complaints.service.js';
import { RecommendationService } from '../src/recommendation/recommendation.service.js';

const TABLE_TOKEN = 'table-token'.padEnd(48, 't');
const SERVICE_TOKEN = 'chatbot-service-token-0123456789abcdef';

describe('chatbot controllers (HTTP)', () => {
  let application: INestApplication;
  const chatSessions = {
    issue: vi.fn(),
    resolve: vi.fn(),
    fetchHistory: vi.fn(),
    streamMessage: vi.fn(),
  };
  const chatbotService = { getContext: vi.fn() };
  const complaints = { report: vi.fn() };
  const recommendations = { recommend: vi.fn() };

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [PublicChatSessionController, InternalChatbotController],
      providers: [
        ChatbotServiceGuard,
        { provide: ChatSessionService, useValue: chatSessions },
        { provide: ChatbotService, useValue: chatbotService },
        { provide: ComplaintsService, useValue: complaints },
        { provide: RecommendationService, useValue: recommendations },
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
    });
    chatSessions.resolve.mockResolvedValue({
      sessionId: 'session',
      tenant: { id: 'tenant', timezone: 'Asia/Jakarta' },
      table: { id: 'table' },
    });
    recommendations.recommend.mockResolvedValue({
      requestId: 'req',
      holdout: false,
      mealTime: 'siang',
      items: [],
    });
    chatSessions.fetchHistory.mockResolvedValue({ pesan: [] });
    chatSessions.streamMessage.mockImplementation(
      (_tableToken, _authHeader, _input, _req, res) => {
        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.write('event: teks\ndata: {"delta":"halo"}\n\n');
        res.end();
        return Promise.resolve();
      },
    );
    chatbotService.getContext.mockResolvedValue({ bestSellers: [] });
    complaints.report.mockResolvedValue({ created: 1 });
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
    expect(response.body.data.sessionId).toBe('session');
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

  it('forwards chat history request with authorization header', async () => {
    const response = await request(application.getHttpServer())
      .get(`/public/tables/${TABLE_TOKEN}/chat/history`)
      .set('Authorization', 'Bearer jwt');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data.pesan).toEqual([]);
    expect(chatSessions.fetchHistory).toHaveBeenCalledWith(
      TABLE_TOKEN,
      'Bearer jwt',
    );
  });

  it('streams chat messages through the session service', async () => {
    const response = await request(application.getHttpServer())
      .post(`/public/tables/${TABLE_TOKEN}/chat/messages`)
      .set('Authorization', 'Bearer jwt')
      .send({
        message: 'halo',
        cart: [],
        clientMessageId: '123e4567-e89b-12d3-a456-426614174000',
      });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(response.text).toContain('event: teks');
    expect(chatSessions.streamMessage).toHaveBeenCalledWith(
      TABLE_TOKEN,
      'Bearer jwt',
      expect.objectContaining({ message: 'halo' }),
      expect.anything(),
      expect.anything(),
    );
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
      tenant: { id: 'tenant', timezone: 'Asia/Jakarta' },
      table: { id: 'table' },
    });
  });

  it('records complaints for the session from the token, not the body', async () => {
    const clientMessageId = '7b0b1c1e-2f0a-4c7e-9a43-0f3f3e3a1c01';
    const response = await request(application.getHttpServer())
      .post('/internal/chatbot/complaints')
      .set('X-Service-Token', SERVICE_TOKEN)
      .set('Authorization', 'Bearer jwt')
      .send({
        clientMessageId,
        tenantId: 'ignored',
        complaints: [{ category: 'lama', summary: ' telp 081234567890 lama ' }],
      });

    expect(response.status).toBe(201);
    expect(response.body.data).toEqual({ created: 1 });
    expect(complaints.report).toHaveBeenCalledWith(
      { tenantId: 'tenant', tableId: 'table', sessionId: 'session' },
      {
        clientMessageId,
        complaints: [{ category: 'lama', summary: 'telp 081**** lama' }],
      },
    );
  });

  it('rejects complaints without the service token or with unknown categories', async () => {
    const unauthorized = await request(application.getHttpServer())
      .post('/internal/chatbot/complaints')
      .set('Authorization', 'Bearer jwt')
      .send({ clientMessageId: 'x', complaints: [] });
    expect(unauthorized.status).toBe(401);

    const invalid = await request(application.getHttpServer())
      .post('/internal/chatbot/complaints')
      .set('X-Service-Token', SERVICE_TOKEN)
      .set('Authorization', 'Bearer jwt')
      .send({
        clientMessageId: '7b0b1c1e-2f0a-4c7e-9a43-0f3f3e3a1c01',
        complaints: [{ category: 'kompensasi', summary: 'diskon' }],
      });
    expect(invalid.status).toBe(400);
    expect(complaints.report).not.toHaveBeenCalled();
  });

  it('recommends for the chatbot with the tenant from the session token', async () => {
    const cart = '11111111-1111-4111-8111-111111111111';
    const response = await request(application.getHttpServer())
      .get(
        `/internal/chatbot/recommendations?surface=chat_tambahan&cart=${cart}`,
      )
      .set('X-Service-Token', SERVICE_TOKEN)
      .set('Authorization', 'Bearer jwt');

    expect(response.status).toBe(200);
    expect(recommendations.recommend).toHaveBeenCalledWith(
      { tenantId: 'tenant', timezone: 'Asia/Jakarta' },
      { surface: 'chat_tambahan', cart: [cart] },
    );
    const unauthorized = await request(application.getHttpServer())
      .get('/internal/chatbot/recommendations?surface=chat')
      .set('Authorization', 'Bearer jwt');
    expect(unauthorized.status).toBe(401);
  });
});
