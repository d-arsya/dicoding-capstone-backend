import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import { ApiEnvelopeResponse } from '../common/api-response.swagger.js';
import { requestContext } from '../observability/request-context.js';
import {
  CashierShiftResponseDto,
  CurrentCashierShiftResponseDto,
} from './cashier-operations-response.dto.js';
import {
  closeShiftSchema,
  openShiftSchema,
  shiftIdParamsSchema,
  type CloseShiftInput,
  type OpenShiftInput,
} from './cashier-operations.schemas.js';
import { CashierShiftService } from './cashier-shift.service.js';

@ApiTags('Cashier Shifts')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.CASHIER)
@Controller('shifts')
export class CashierShiftController {
  constructor(private readonly shifts: CashierShiftService) {}

  @Get('current')
  @ApiEnvelopeResponse(CurrentCashierShiftResponseDto)
  @ApiOperation({
    operationId: 'getCurrentCashierShift',
    summary: 'Get the open tenant cashier shift',
  })
  current(@CurrentUser() user: AuthenticatedUser) {
    return this.shifts.current(user);
  }

  @Post()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['openingCash'],
      properties: { openingCash: { type: 'integer', minimum: 0 } },
    },
  })
  @ApiEnvelopeResponse(CashierShiftResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'openCashierShift',
    summary: 'Open the shared tenant cashier shift',
  })
  async open(
    @CurrentUser() user: AuthenticatedUser,
    @Body({ schema: openShiftSchema }) input: OpenShiftInput,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return unwrapReplay(
      await this.shifts.open(
        user,
        input,
        key,
        requestContext.getStore()?.requestId ?? null,
      ),
      response,
    );
  }

  @Post(':id/close')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['countedCash'],
      properties: { countedCash: { type: 'integer', minimum: 0 } },
    },
  })
  @ApiEnvelopeResponse(CashierShiftResponseDto)
  @ApiOperation({
    operationId: 'closeCashierShift',
    summary: 'Close and reconcile the shared tenant cashier shift',
  })
  async close(
    @CurrentUser() user: AuthenticatedUser,
    @Param({ schema: shiftIdParamsSchema }) params: { id: string },
    @Body({ schema: closeShiftSchema }) input: CloseShiftInput,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return unwrapReplay(
      await this.shifts.close(
        user,
        params.id,
        input,
        key,
        requestContext.getStore()?.requestId ?? null,
      ),
      response,
    );
  }
}

function unwrapReplay<T>(
  result: T | { data: T; replay: boolean },
  response: Response,
): T {
  if (typeof result === 'object' && result !== null && 'replay' in result) {
    response.setHeader('X-Idempotent-Replay', 'true');
    return result.data;
  }
  return result;
}
