import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBody,
  ApiCookieAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { CurrentUser, Roles, SkipCsrf } from '../auth/auth.decorators.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import { ApiEnvelopeResponse } from '../common/api-response.swagger.js';
import { requestContext } from '../observability/request-context.js';
import {
  OrderTransitionResponseDto,
  PaymentProofAccessResponseDto,
  PaymentProofRejectionResponseDto,
  PaymentProofResponseDto,
  PaymentSettlementResponseDto,
  ProofUploadResponseDto,
  RealtimeCredentialsResponseDto,
} from './payment-response.dto.js';
import {
  orderTransitionSchema,
  paymentOrderIdSchema,
  proofAcceptSchema,
  proofAttemptParamsSchema,
  proofConfirmSchema,
  proofRejectSchema,
  proofUploadSchema,
  type OrderTransitionInput,
  type ProofAcceptInput,
  type ProofConfirmInput,
  type ProofRejectInput,
  type ProofUploadInput,
} from './payment.schemas.js';
import { PaymentService } from './payment.service.js';

@ApiTags('Payment')
@Controller('public/orders')
export class PublicPaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Post(':orderToken/payment-proof-upload')
  @SkipCsrf()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['contentType', 'contentLength'],
      properties: {
        contentType: {
          type: 'string',
          enum: ['image/jpeg', 'image/png', 'image/webp'],
        },
        contentLength: { type: 'integer', maximum: 5242880 },
      },
    },
  })
  @ApiEnvelopeResponse(ProofUploadResponseDto)
  @ApiOperation({
    operationId: 'createPaymentProofUpload',
    summary: 'Create a private QRIS proof upload URL',
  })
  upload(
    @Param('orderToken') token: string,
    @Body({ schema: proofUploadSchema }) input: ProofUploadInput,
  ) {
    return this.paymentService.createProofUpload(token, input);
  }

  @Post(':orderToken/payment-proof-confirm')
  @SkipCsrf()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['storageKey'],
      properties: { storageKey: { type: 'string' } },
    },
  })
  @ApiEnvelopeResponse(PaymentProofResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'confirmPaymentProof',
    summary: 'Confirm an uploaded QRIS proof',
  })
  async confirm(
    @Param('orderToken') token: string,
    @Body({ schema: proofConfirmSchema }) input: ProofConfirmInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.paymentService.confirmProof(
      token,
      input,
      idempotencyKey,
      requestContext.getStore()?.requestId ?? null,
    );
    if (result.replay) response.setHeader('X-Idempotent-Replay', 'true');
    return result.data;
  }

  @Get(':orderToken/realtime-credentials')
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(RealtimeCredentialsResponseDto)
  @ApiOperation({
    operationId: 'getPublicRealtimeCredentials',
    summary: 'Get realtime credentials for a public order',
  })
  realtime(@Param('orderToken') token: string) {
    return this.paymentService.publicRealtime(token);
  }
}

@ApiTags('Payment')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.CASHIER)
@Controller('orders')
export class CashierPaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Post(':id/confirm-cash')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiEnvelopeResponse(PaymentSettlementResponseDto)
  @ApiOperation({
    operationId: 'confirmCashPayment',
    summary: 'Confirm a cash payment',
  })
  async confirmCash(
    @Param({ schema: paymentOrderIdSchema }) params: { id: string },
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return unwrapReplay(
      await this.paymentService.confirmCash(
        params.id,
        user,
        idempotencyKey,
        requestContext.getStore()?.requestId ?? null,
      ),
      response,
    );
  }

  @Post(':id/confirm-qris')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['externalVerificationConfirmed'],
      properties: {
        externalVerificationConfirmed: { type: 'boolean', enum: [true] },
        externalReference: { type: 'string', maxLength: 120 },
      },
    },
  })
  @ApiEnvelopeResponse(PaymentSettlementResponseDto)
  @ApiOperation({
    operationId: 'confirmManualQrisPayment',
    summary: 'Confirm an in-person QRIS payment for a cashier-created order',
  })
  async confirmQris(
    @Param({ schema: paymentOrderIdSchema }) params: { id: string },
    @Body({ schema: proofAcceptSchema }) input: ProofAcceptInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return unwrapReplay(
      await this.paymentService.confirmManualQris(
        params.id,
        input,
        user,
        idempotencyKey,
        requestContext.getStore()?.requestId ?? null,
      ),
      response,
    );
  }

  @Post(':id/payment-proofs/:attemptId/accept')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['externalVerificationConfirmed'],
      properties: {
        externalVerificationConfirmed: { type: 'boolean', enum: [true] },
        externalReference: { type: 'string', maxLength: 120 },
      },
    },
  })
  @ApiEnvelopeResponse(PaymentSettlementResponseDto)
  @ApiOperation({
    operationId: 'acceptPaymentProof',
    summary: 'Accept a QRIS payment proof',
  })
  async accept(
    @Param({ schema: proofAttemptParamsSchema })
    params: { id: string; attemptId: string },
    @Body({ schema: proofAcceptSchema }) input: ProofAcceptInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return unwrapReplay(
      await this.paymentService.acceptProof(
        params.id,
        params.attemptId,
        input,
        user,
        idempotencyKey,
        requestContext.getStore()?.requestId ?? null,
      ),
      response,
    );
  }

  @Post(':id/payment-proofs/:attemptId/reject')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['rejectionCode'],
      properties: {
        rejectionCode: {
          type: 'string',
          enum: [
            'unreadable',
            'amount_mismatch',
            'wrong_recipient',
            'duplicate',
            'other',
          ],
        },
        rejectionNote: { type: 'string', maxLength: 200 },
      },
    },
  })
  @ApiEnvelopeResponse(PaymentProofRejectionResponseDto)
  @ApiOperation({
    operationId: 'rejectPaymentProof',
    summary: 'Reject a QRIS payment proof',
  })
  async reject(
    @Param({ schema: proofAttemptParamsSchema })
    params: { id: string; attemptId: string },
    @Body({ schema: proofRejectSchema }) input: ProofRejectInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return unwrapReplay(
      await this.paymentService.rejectProof(
        params.id,
        params.attemptId,
        input,
        user,
        idempotencyKey,
        requestContext.getStore()?.requestId ?? null,
      ),
      response,
    );
  }

  @Post(':id/payment-proofs/:attemptId/access')
  @ApiEnvelopeResponse(PaymentProofAccessResponseDto)
  @ApiOperation({
    operationId: 'accessPaymentProof',
    summary: 'Create a private payment proof download URL',
  })
  access(
    @Param({ schema: proofAttemptParamsSchema })
    params: { id: string; attemptId: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.paymentService.accessProof(
      params.id,
      params.attemptId,
      user,
      requestContext.getStore()?.requestId ?? null,
    );
  }

  @Post(':id/transition')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['status'],
      properties: {
        status: { type: 'string', enum: ['processing', 'ready', 'delivered'] },
      },
    },
  })
  @ApiEnvelopeResponse(OrderTransitionResponseDto)
  @ApiOperation({
    operationId: 'transitionOrderStatus',
    summary: 'Advance order fulfillment status',
  })
  async transition(
    @Param({ schema: paymentOrderIdSchema }) params: { id: string },
    @Body({ schema: orderTransitionSchema }) input: OrderTransitionInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return unwrapReplay(
      await this.paymentService.transition(
        params.id,
        input,
        user,
        idempotencyKey,
        requestContext.getStore()?.requestId ?? null,
      ),
      response,
    );
  }
}

@ApiTags('Realtime')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.CASHIER)
@Controller('realtime')
export class StaffRealtimeController {
  constructor(private readonly paymentService: PaymentService) {}

  @Get('credentials')
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(RealtimeCredentialsResponseDto)
  @ApiOperation({
    operationId: 'getStaffRealtimeCredentials',
    summary: 'Get realtime credentials for cashier queue',
  })
  realtime(@CurrentUser() user: AuthenticatedUser) {
    return this.paymentService.staffRealtime(user);
  }
}

function unwrapReplay<T>(
  result: T | { data: T; replay: boolean },
  response: Response,
): T {
  if (
    typeof result === 'object' &&
    result !== null &&
    'replay' in result &&
    result.replay
  ) {
    response.setHeader('X-Idempotent-Replay', 'true');
    return result.data;
  }
  return result as T;
}
