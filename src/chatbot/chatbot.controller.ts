import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { SkipCsrf } from '../auth/auth.decorators.js';
import { ApiEnvelopeResponse } from '../common/api-response.swagger.js';
import { ReportComplaintsResponseDto } from '../complaints/complaint-response.dto.js';
import {
  reportComplaintsSchema,
  type ReportComplaintsInput,
} from '../complaints/complaint.schemas.js';
import { ComplaintsService } from '../complaints/complaints.service.js';
import { RecommendationResponseDto } from '../recommendation/recommendation-response.dto.js';
import { RecommendationService } from '../recommendation/recommendation.service.js';
import {
  chatbotRecommendationQuerySchema,
  type ChatbotRecommendationQuery,
} from '../recommendation/recommendation.schemas.js';
import { tableTokenParamsSchema } from '../orders/order.schemas.js';
import { ChatSessionService } from './chat-session.service.js';
import { ChatbotServiceGuard } from './chatbot-service.guard.js';
import {
  ChatHistoryResponseDto,
  ChatSessionResponseDto,
  ChatbotContextResponseDto,
} from './chatbot-response.dto.js';
import {
  chatMessageInputSchema,
  chatSessionCreateSchema,
  type ChatMessageInput,
  type ChatSessionCreateInput,
} from './chatbot.schemas.js';
import { ChatbotService } from './chatbot.service.js';
import type { ChatSession, ChatbotRequest } from './chatbot.types.js';

@ApiTags('Public Chat')
@Controller('public/tables')
export class PublicChatSessionController {
  constructor(private readonly chatSessions: ChatSessionService) {}

  @Post(':tableToken/chat-sessions')
  @SkipCsrf()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(ChatSessionResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'createChatSession',
    summary: 'Issue or renew a chatbot session token for a table',
  })
  create(
    @Param({ schema: tableTokenParamsSchema }) params: { tableToken: string },
    @Body({ schema: chatSessionCreateSchema }) input: ChatSessionCreateInput,
  ) {
    return this.chatSessions.issue(params.tableToken, input);
  }

  @Get(':tableToken/chat/history')
  @SkipCsrf()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @ApiEnvelopeResponse(ChatHistoryResponseDto)
  @ApiOperation({
    operationId: 'getChatHistory',
    summary: 'Get chat conversation history for this table session',
  })
  history(
    @Param({ schema: tableTokenParamsSchema }) params: { tableToken: string },
    @Headers('authorization') authHeader: string | undefined,
  ) {
    return this.chatSessions.fetchHistory(params.tableToken, authHeader);
  }

  @Post(':tableToken/chat/messages')
  @SkipCsrf()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiBearerAuth()
  @ApiOperation({
    operationId: 'streamChatMessage',
    summary: 'Send a message and stream the chatbot response via SSE',
  })
  async stream(
    @Param({ schema: tableTokenParamsSchema }) params: { tableToken: string },
    @Body({ schema: chatMessageInputSchema }) input: ChatMessageInput,
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.chatSessions.streamMessage(
      params.tableToken,
      authHeader,
      input,
      req,
      res,
    );
  }
}

@ApiTags('Internal Chatbot')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Service-Token', required: true })
@SkipThrottle()
@UseGuards(ChatbotServiceGuard)
@Controller('internal/chatbot')
export class InternalChatbotController {
  constructor(
    private readonly chatbotService: ChatbotService,
    private readonly complaints: ComplaintsService,
    private readonly recommendations: RecommendationService,
  ) {}

  @Get('recommendations')
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(RecommendationResponseDto)
  @ApiOperation({
    operationId: 'getChatbotRecommendations',
    summary: 'Recommend menu items for the chatbot with the latest cart',
  })
  getRecommendations(
    @Req() request: ChatbotRequest,
    @Query({ schema: chatbotRecommendationQuerySchema })
    query: ChatbotRecommendationQuery,
  ) {
    // Tenant dari token sesi chat; isi keranjang hanya id menu.
    const { tenant } = request.chatSession as ChatSession;
    return this.recommendations.recommend(
      { tenantId: tenant.id, timezone: tenant.timezone },
      { surface: query.surface, cart: query.cart },
    );
  }

  @Get('context')
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(ChatbotContextResponseDto)
  @ApiOperation({
    operationId: 'getChatbotContext',
    summary: 'Get menu, tenant info, and best sellers for a chat session',
  })
  getContext(@Req() request: ChatbotRequest) {
    // ChatbotServiceGuard selalu mengisi chatSession sebelum handler berjalan.
    return this.chatbotService.getContext(request.chatSession as ChatSession);
  }

  @Post('complaints')
  // Server-to-server tanpa cookie: dijaga X-Service-Token + token sesi, bukan CSRF.
  @SkipCsrf()
  @HttpCode(201)
  @ApiEnvelopeResponse(ReportComplaintsResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'reportChatComplaints',
    summary: 'Record complaints reported by the chatbot for the session table',
  })
  reportComplaints(
    @Req() request: ChatbotRequest,
    @Body({ schema: reportComplaintsSchema }) input: ReportComplaintsInput,
  ) {
    // Tenant dan meja dari token sesi, bukan dari isi permintaan.
    const session = request.chatSession as ChatSession;
    return this.complaints.report(
      {
        tenantId: session.tenant.id,
        tableId: session.table.id,
        sessionId: session.sessionId,
      },
      input,
    );
  }
}
