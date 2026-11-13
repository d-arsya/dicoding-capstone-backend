import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import { requestContext } from '../observability/request-context.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import {
  tableCreateSchema,
  tableIdParamsSchema,
  tableListSchema,
  tableTokenParamsSchema,
  tableUpdateSchema,
  type TableCreateInput,
  type TableListInput,
  type TableUpdateInput,
} from './tables.schemas.js';
import { TablesService } from './tables.service.js';
import {
  PublicTableResponseDto,
  TableResponseDto,
} from './tables-response.dto.js';

@ApiTags('Meja')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('tables')
export class TablesController {
  constructor(private readonly tablesService: TablesService) {}

  @Get()
  @ApiPaginatedResponse(TableResponseDto)
  @ApiOperation({
    operationId: 'listTables',
    summary: 'List restaurant tables',
  })
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: tableListSchema }) input: TableListInput,
  ) {
    return this.tablesService.list(actor, input);
  }

  @Post()
  @ApiEnvelopeResponse(TableResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'createTable',
    summary: 'Create a restaurant table',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        name: { type: 'string' },
        sortOrder: { type: 'integer' },
        isActive: { type: 'boolean' },
      },
      required: ['code', 'name'],
    },
  })
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: tableCreateSchema }) input: TableCreateInput,
  ) {
    return this.tablesService.create(actor, input, this.requestId());
  }

  @Patch(':id')
  @ApiEnvelopeResponse(TableResponseDto)
  @ApiOperation({
    operationId: 'updateTable',
    summary: 'Update a restaurant table',
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: tableIdParamsSchema }) params: { id: string },
    @Body({ schema: tableUpdateSchema }) input: TableUpdateInput,
  ) {
    return this.tablesService.update(actor, params.id, input, this.requestId());
  }

  @Post(':id/rotate-token')
  @HttpCode(200)
  @ApiEnvelopeResponse(TableResponseDto)
  @ApiOperation({
    operationId: 'rotateTableQrToken',
    summary: 'Rotate a table QR token',
  })
  rotateToken(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: tableIdParamsSchema }) params: { id: string },
  ) {
    return this.tablesService.rotateToken(actor, params.id, this.requestId());
  }

  private requestId() {
    return requestContext.getStore()?.requestId ?? null;
  }
}

@ApiTags('Public Table')
@Controller('public/tables')
export class PublicTablesController {
  constructor(private readonly tablesService: TablesService) {}

  @Get(':token')
  @ApiEnvelopeResponse(PublicTableResponseDto)
  @ApiOperation({
    operationId: 'resolvePublicTable',
    summary: 'Resolve a public table QR token',
  })
  resolve(
    @Param({ schema: tableTokenParamsSchema }) params: { token: string },
  ) {
    return this.tablesService.resolvePublicToken(params.token);
  }
}
