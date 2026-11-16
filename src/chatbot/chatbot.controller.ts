import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SkipCsrf } from '../auth/auth.decorators.js';
import { ApiEnvelopeResponse } from '../common/api-response.swagger.js';
import { tableTokenParamsSchema } from '../orders/order.schemas.js';
import { ChatSessionService } from './chat-session.service.js';
import { ChatbotServiceGuard } from './chatbot-service.guard.js';
import {
  ChatSessionResponseDto,
  ChatbotContextResponseDto,
} from './chatbot-response.dto.js';
import {
  chatSessionCreateSchema,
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
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        previousToken: {
          type: 'string',
          description: 'Token sesi lama untuk melanjutkan percakapan',
        },
      },
    },
    required: false,
  })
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
}

@ApiTags('Internal Chatbot')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Service-Token', required: true })
@SkipThrottle()
@UseGuards(ChatbotServiceGuard)
@Controller('internal/chatbot')
export class InternalChatbotController {
  constructor(private readonly chatbotService: ChatbotService) {}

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
}
