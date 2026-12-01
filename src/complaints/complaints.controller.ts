import {
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import {
  ActiveComplaintsResponseDto,
  ComplaintHistoryItemDto,
  ComplaintSummaryResponseDto,
  HandledComplaintDto,
} from './complaint-response.dto.js';
import {
  complaintIdParamsSchema,
  complaintSummarySchema,
  listComplaintsSchema,
  type ComplaintSummaryInput,
  type ListComplaintsInput,
} from './complaint.schemas.js';
import { ComplaintsService } from './complaints.service.js';

/** Notifikasi di layar kasir: meja + kategori, tanpa ringkasan untuk peran apa pun. */
@ApiTags('Cashier Complaints')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.CASHIER, UserRole.OWNER, UserRole.ADMIN)
@Controller('cashier/complaints')
export class CashierComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(ActiveComplaintsResponseDto)
  @ApiOperation({
    operationId: 'listActiveComplaints',
    summary: 'List unhandled chat complaints (table and category only)',
  })
  active(@CurrentUser() user: AuthenticatedUser) {
    return this.complaints.active(user.tenantId);
  }

  @Post(':id/handle')
  @HttpCode(200)
  @ApiEnvelopeResponse(HandledComplaintDto)
  @ApiOperation({
    operationId: 'handleComplaint',
    summary: 'Mark a chat complaint as handled',
  })
  handle(
    @CurrentUser() user: AuthenticatedUser,
    @Param({ schema: complaintIdParamsSchema }) params: { id: string },
  ) {
    return this.complaints.handle(user.tenantId, user.id, params.id);
  }
}

/** Riwayat keluhan dengan ringkasan: hanya Owner dan Admin tenant. */
@ApiTags('Complaints')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
@Controller('complaints')
export class ComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiPaginatedResponse(ComplaintHistoryItemDto)
  @ApiOperation({
    operationId: 'listComplaints',
    summary: 'List chat complaints with summaries',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query({ schema: listComplaintsSchema }) input: ListComplaintsInput,
  ) {
    return this.complaints.history(user.tenantId, input);
  }

  @Get('summary')
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(ComplaintSummaryResponseDto)
  @ApiOperation({
    operationId: 'getComplaintsSummary',
    summary: 'Count chat complaints by category for the dashboard',
  })
  summary(
    @CurrentUser() user: AuthenticatedUser,
    @Query({ schema: complaintSummarySchema }) input: ComplaintSummaryInput,
  ) {
    return this.complaints.summary(user.tenantId, input);
  }
}
