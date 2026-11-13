import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  paginationSchema,
  resetPasswordSchema,
  resetPinSchema,
  staffIdParamsSchema,
  staffCreateSchema,
  staffUpdateSchema,
  type PaginationInput,
  type ResetPasswordInput,
  type ResetPinInput,
  type StaffCreateInput,
  type StaffUpdateInput,
} from '../auth/auth.schemas.js';
import { requestContext } from '../observability/request-context.js';
import { StaffService } from './staff.service.js';
import {
  StaffActionResponseDto,
  StaffResponseDto,
} from './staff-response.dto.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';

@ApiTags('Staff')
@ApiCookieAuth('access_token')
@Controller('staff')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  @Get()
  @ApiOperation({ summary: 'List staff accounts in the actor scope' })
  @ApiPaginatedResponse(StaffResponseDto)
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: paginationSchema }) pagination: PaginationInput,
  ) {
    return this.staffService.list(actor, pagination);
  }

  @Post()
  @ApiOperation({
    summary: 'Create an Admin or Cashier account in the actor scope',
  })
  @ApiEnvelopeResponse(StaffResponseDto, { status: 201 })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email' },
        displayName: { type: 'string' },
        role: { type: 'string', enum: ['admin', 'cashier'] },
        password: { type: 'string', format: 'password' },
        pin: { type: 'string', pattern: '^\\d{4}$' },
      },
      required: ['email', 'displayName', 'role', 'password', 'pin'],
    },
  })
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: staffCreateSchema }) input: StaffCreateInput,
  ) {
    return this.staffService.create(
      actor,
      input,
      requestContext.getStore()?.requestId ?? null,
    );
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update staff identity or status' })
  @ApiEnvelopeResponse(StaffResponseDto)
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email' },
        displayName: { type: 'string' },
        status: { type: 'string', enum: ['active', 'disabled'] },
      },
    },
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: staffIdParamsSchema }) params: { id: string },
    @Body({ schema: staffUpdateSchema }) input: StaffUpdateInput,
  ) {
    return this.staffService.update(
      actor,
      params.id,
      input,
      requestContext.getStore()?.requestId ?? null,
    );
  }

  @Post(':id/reset-password')
  @ApiOperation({ summary: 'Reset a managed staff password' })
  @ApiEnvelopeResponse(StaffActionResponseDto, { status: 201 })
  @ApiBody({
    schema: {
      type: 'object',
      properties: { password: { type: 'string', format: 'password' } },
      required: ['password'],
    },
  })
  resetPassword(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: staffIdParamsSchema }) params: { id: string },
    @Body({ schema: resetPasswordSchema }) input: ResetPasswordInput,
  ) {
    return this.staffService
      .resetPassword(
        actor,
        params.id,
        input,
        requestContext.getStore()?.requestId ?? null,
      )
      .then(() => ({ reset: true }));
  }

  @Post(':id/reset-pin')
  @ApiOperation({ summary: 'Reset a managed staff PIN' })
  @ApiEnvelopeResponse(StaffActionResponseDto, { status: 201 })
  @ApiBody({
    schema: {
      type: 'object',
      properties: { pin: { type: 'string', pattern: '^\\d{4}$' } },
      required: ['pin'],
    },
  })
  resetPin(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: staffIdParamsSchema }) params: { id: string },
    @Body({ schema: resetPinSchema }) input: ResetPinInput,
  ) {
    return this.staffService
      .resetPin(
        actor,
        params.id,
        input,
        requestContext.getStore()?.requestId ?? null,
      )
      .then(() => ({ reset: true }));
  }
}
