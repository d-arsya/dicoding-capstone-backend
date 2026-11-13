import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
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
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import { requestContext } from '../observability/request-context.js';
import {
  ingredientCreateSchema,
  ingredientIdParamsSchema,
  ingredientListSchema,
  ingredientUpdateSchema,
  menuRecipeParamsSchema,
  menuRecipeSchema,
  purchaseCreateSchema,
  purchaseIdParamsSchema,
  purchaseListSchema,
  purchaseReceiveSchema,
  purchaseUpdateSchema,
  stockBatchListSchema,
  stockLedgerListSchema,
  type IngredientCreateInput,
  type IngredientListInput,
  type IngredientUpdateInput,
  type MenuRecipeInput,
  type PurchaseCreateInput,
  type PurchaseListInput,
  type PurchaseReceiveInput,
  type PurchaseUpdateInput,
  type StockBatchListInput,
  type StockLedgerListInput,
} from './inventory.schemas.js';
import { InventoryService } from './inventory.service.js';
import {
  IngredientResponseDto,
  MenuRecipeResponseDto,
  PurchaseResponseDto,
  StockBatchResponseDto,
  StockLedgerResponseDto,
} from './inventory-response.dto.js';

@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
@ApiTags('Inventory')
@Controller('ingredients')
export class IngredientController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @ApiPaginatedResponse(IngredientResponseDto)
  @ApiOperation({
    operationId: 'listIngredients',
    summary: 'List ingredients and stock summary',
  })
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: ingredientListSchema }) input: IngredientListInput,
  ) {
    return this.inventoryService.listIngredients(actor.tenantId, input);
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(IngredientResponseDto, { status: 201 })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        baseUnit: { type: 'string', enum: ['gram', 'milliliter', 'piece'] },
        requiresExpiry: { type: 'boolean' },
        lowStockThreshold: { type: 'integer' },
      },
      required: ['name', 'baseUnit'],
    },
  })
  @ApiOperation({
    operationId: 'createIngredient',
    summary: 'Create an ingredient',
  })
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: ingredientCreateSchema }) input: IngredientCreateInput,
  ) {
    return this.inventoryService.createIngredient(
      actor,
      input,
      this.requestId(),
    );
  }

  @Get(':id')
  @ApiEnvelopeResponse(IngredientResponseDto)
  @ApiOperation({ operationId: 'getIngredient', summary: 'Get an ingredient' })
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: ingredientIdParamsSchema }) params: { id: string },
  ) {
    return this.inventoryService.getIngredient(actor.tenantId, params.id);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(IngredientResponseDto)
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        requiresExpiry: { type: 'boolean' },
        lowStockThreshold: { type: 'integer' },
        isActive: { type: 'boolean' },
      },
    },
  })
  @ApiOperation({
    operationId: 'updateIngredient',
    summary: 'Update an ingredient',
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: ingredientIdParamsSchema }) params: { id: string },
    @Body({ schema: ingredientUpdateSchema }) input: IngredientUpdateInput,
  ) {
    return this.inventoryService.updateIngredient(
      actor,
      params.id,
      input,
      this.requestId(),
    );
  }

  private requestId() {
    return requestContext.getStore()?.requestId ?? null;
  }
}

@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
@ApiTags('Inventory')
@Controller('purchases')
export class PurchaseController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @ApiPaginatedResponse(PurchaseResponseDto)
  @ApiOperation({ operationId: 'listPurchases', summary: 'List purchases' })
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: purchaseListSchema }) input: PurchaseListInput,
  ) {
    return this.inventoryService.listPurchases(actor.tenantId, input);
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(PurchaseResponseDto, { status: 201 })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        purchasedOn: { type: 'string', format: 'date' },
        supplierName: { type: 'string', nullable: true },
        referenceNumber: { type: 'string', nullable: true },
        note: { type: 'string', nullable: true },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              ingredientId: { type: 'string', format: 'uuid' },
              quantity: { type: 'integer' },
              totalCost: { type: 'integer' },
              expiresOn: { type: 'string', format: 'date' },
            },
            required: ['ingredientId', 'quantity', 'totalCost'],
          },
        },
      },
      required: ['purchasedOn', 'items'],
    },
  })
  @ApiOperation({
    operationId: 'createPurchase',
    summary: 'Create a purchase draft',
  })
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: purchaseCreateSchema }) input: PurchaseCreateInput,
  ) {
    return this.inventoryService.createPurchase(actor, input, this.requestId());
  }

  @Get(':id')
  @ApiEnvelopeResponse(PurchaseResponseDto)
  @ApiOperation({ operationId: 'getPurchase', summary: 'Get a purchase' })
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: purchaseIdParamsSchema }) params: { id: string },
  ) {
    return this.inventoryService.getPurchase(actor.tenantId, params.id);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(PurchaseResponseDto)
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        purchasedOn: { type: 'string', format: 'date' },
        supplierName: { type: 'string', nullable: true },
        referenceNumber: { type: 'string', nullable: true },
        note: { type: 'string', nullable: true },
        items: { type: 'array', items: { type: 'object' } },
      },
    },
  })
  @ApiOperation({
    operationId: 'updatePurchase',
    summary: 'Update a purchase draft',
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: purchaseIdParamsSchema }) params: { id: string },
    @Body({ schema: purchaseUpdateSchema }) input: PurchaseUpdateInput,
  ) {
    return this.inventoryService.updatePurchase(
      actor,
      params.id,
      input,
      this.requestId(),
    );
  }

  @Post(':id/receive')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 used to make receive exactly-once',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: { receivedAt: { type: 'string', format: 'date-time' } },
      required: ['receivedAt'],
    },
  })
  @ApiEnvelopeResponse(PurchaseResponseDto)
  @ApiOperation({
    operationId: 'receivePurchase',
    summary: 'Receive a purchase into stock',
  })
  async receive(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: purchaseIdParamsSchema }) params: { id: string },
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body({ schema: purchaseReceiveSchema }) input: PurchaseReceiveInput,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.inventoryService.receivePurchase(
      actor,
      params.id,
      input,
      idempotencyKey,
      this.requestId(),
    );
    if (result.replay) response.setHeader('X-Idempotent-Replay', 'true');
    return result.data;
  }

  @Post(':id/cancel')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  @ApiEnvelopeResponse(PurchaseResponseDto)
  @ApiOperation({
    operationId: 'cancelPurchase',
    summary: 'Cancel a purchase draft',
  })
  cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: purchaseIdParamsSchema }) params: { id: string },
  ) {
    return this.inventoryService.cancelPurchase(
      actor,
      params.id,
      this.requestId(),
    );
  }

  private requestId() {
    return requestContext.getStore()?.requestId ?? null;
  }
}

@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
@ApiTags('Inventory')
@Controller('stock-batches')
export class StockBatchController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @ApiPaginatedResponse(StockBatchResponseDto)
  @ApiOperation({
    operationId: 'listStockBatches',
    summary: 'List stock batches in FEFO order',
  })
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: stockBatchListSchema }) input: StockBatchListInput,
  ) {
    return this.inventoryService.listBatches(actor.tenantId, input);
  }
}

@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
@ApiTags('Inventory')
@Controller('stock-ledger')
export class StockLedgerController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @ApiPaginatedResponse(StockLedgerResponseDto)
  @ApiOperation({
    operationId: 'listStockLedger',
    summary: 'List immutable stock ledger entries',
  })
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: stockLedgerListSchema }) input: StockLedgerListInput,
  ) {
    return this.inventoryService.listLedger(actor.tenantId, input);
  }
}

@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
@ApiTags('Inventory BOM')
@Controller('menu-items')
export class MenuRecipeController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get(':id/recipe')
  @ApiEnvelopeResponse(MenuRecipeResponseDto)
  @ApiOperation({
    operationId: 'getMenuRecipe',
    summary: 'Get a menu recipe and option adjustments',
  })
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuRecipeParamsSchema }) params: { id: string },
  ) {
    return this.inventoryService.getRecipe(actor.tenantId, params.id);
  }

  @Put(':id/recipe')
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(MenuRecipeResponseDto)
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        expectedRevision: { type: 'integer' },
        components: { type: 'array', items: { type: 'object' } },
        optionAdjustments: { type: 'array', items: { type: 'object' } },
      },
      required: ['expectedRevision', 'components', 'optionAdjustments'],
    },
  })
  @ApiOperation({
    operationId: 'replaceMenuRecipe',
    summary: 'Replace a menu recipe',
  })
  replace(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuRecipeParamsSchema }) params: { id: string },
    @Body({ schema: menuRecipeSchema }) input: MenuRecipeInput,
  ) {
    return this.inventoryService.updateRecipe(
      actor,
      params.id,
      input,
      this.requestId(),
    );
  }

  private requestId() {
    return requestContext.getStore()?.requestId ?? null;
  }
}
