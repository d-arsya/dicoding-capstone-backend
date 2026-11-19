import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import { ActionResultDto } from '../common/api-response.dto.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import { requestContext } from '../observability/request-context.js';
import {
  categoryCreateSchema,
  categoryIdParamsSchema,
  categoryListSchema,
  categoryUpdateSchema,
  imageConfirmSchema,
  imageUploadSchema,
  menuItemCreateSchema,
  menuItemIdParamsSchema,
  menuItemListSchema,
  menuItemUpdateSchema,
  menuOptionChoiceCreateSchema,
  menuOptionChoiceGroupParamsSchema,
  menuOptionChoiceIdParamsSchema,
  menuOptionChoiceUpdateSchema,
  menuOptionGroupCreateSchema,
  menuOptionGroupIdParamsSchema,
  menuOptionGroupUpdateSchema,
  type CategoryCreateInput,
  type CategoryListInput,
  type CategoryUpdateInput,
  type ImageConfirmInput,
  type ImageUploadInput,
  type MenuItemCreateInput,
  type MenuItemListInput,
  type MenuItemUpdateInput,
  type MenuOptionChoiceCreateInput,
  type MenuOptionChoiceUpdateInput,
  type MenuOptionGroupCreateInput,
  type MenuOptionGroupUpdateInput,
} from './catalog.schemas.js';
import { CategoryService } from './category.service.js';
import { MenuOptionService } from './menu-option.service.js';
import { MenuService } from './menu.service.js';
import { MenuImageUploadResponseDto } from './catalog-upload-response.dto.js';
import {
  CategoryResponseDto,
  MenuItemResponseDto,
  MenuOptionChoiceResponseDto,
  MenuOptionGroupResponseDto,
} from './catalog-response.dto.js';

@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@ApiTags('Kategori')
@Controller('categories')
export class CategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  @Get()
  @ApiPaginatedResponse(CategoryResponseDto)
  @ApiOperation({
    operationId: 'listCategories',
    summary: 'List menu categories',
  })
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: categoryListSchema }) input: CategoryListInput,
  ) {
    return this.categoryService.listCategories(actor, input);
  }

  @Post()
  @ApiEnvelopeResponse(CategoryResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'createCategory',
    summary: 'Create a menu category',
  })
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: categoryCreateSchema }) input: CategoryCreateInput,
  ) {
    return this.categoryService.createCategory(actor, input, this.requestId());
  }

  @Patch(':id')
  @ApiEnvelopeResponse(CategoryResponseDto)
  @ApiOperation({
    operationId: 'updateCategory',
    summary: 'Update a menu category',
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: categoryIdParamsSchema }) params: { id: string },
    @Body({ schema: categoryUpdateSchema }) input: CategoryUpdateInput,
  ) {
    return this.categoryService.updateCategory(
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
@Roles(UserRole.ADMIN)
@ApiTags('Menu')
@Controller('menu-items')
export class MenuController {
  constructor(
    private readonly menuService: MenuService,
    private readonly menuOptionService: MenuOptionService,
  ) {}

  @Get()
  @ApiPaginatedResponse(MenuItemResponseDto)
  @ApiOperation({ operationId: 'listMenuItems', summary: 'List menu items' })
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: menuItemListSchema }) input: MenuItemListInput,
  ) {
    return this.menuService.listMenuItems(actor, input);
  }

  @Get(':id')
  @ApiEnvelopeResponse(MenuItemResponseDto)
  @ApiOperation({
    operationId: 'getMenuItem',
    summary: 'Get a menu item with options',
  })
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuItemIdParamsSchema }) params: { id: string },
  ) {
    return this.menuService.getMenuItem(actor.tenantId, params.id);
  }

  @Post()
  @ApiEnvelopeResponse(MenuItemResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'createMenuItem',
    summary: 'Create a menu item',
  })
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: menuItemCreateSchema }) input: MenuItemCreateInput,
  ) {
    return this.menuService.createMenuItem(actor, input, this.requestId());
  }

  @Patch(':id')
  @ApiEnvelopeResponse(MenuItemResponseDto)
  @ApiOperation({
    operationId: 'updateMenuItem',
    summary: 'Update a menu item',
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuItemIdParamsSchema }) params: { id: string },
    @Body({ schema: menuItemUpdateSchema }) input: MenuItemUpdateInput,
  ) {
    return this.menuService.updateMenuItem(
      actor,
      params.id,
      input,
      this.requestId(),
    );
  }

  @Post(':id/option-groups')
  @ApiEnvelopeResponse(MenuOptionGroupResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'createMenuOptionGroup',
    summary: 'Create a menu option group',
  })
  createGroup(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuItemIdParamsSchema }) params: { id: string },
    @Body({ schema: menuOptionGroupCreateSchema })
    input: MenuOptionGroupCreateInput,
  ) {
    return this.menuOptionService.createOptionGroup(
      actor,
      params.id,
      input,
      this.requestId(),
    );
  }

  @Post(':id/image-upload')
  @HttpCode(200)
  @ApiEnvelopeResponse(MenuImageUploadResponseDto)
  @ApiOperation({
    operationId: 'createMenuImageUpload',
    summary: 'Create a presigned menu image upload URL',
  })
  createImageUpload(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuItemIdParamsSchema }) params: { id: string },
    @Body({ schema: imageUploadSchema }) input: ImageUploadInput,
  ) {
    return this.menuService.createImageUpload(
      actor,
      params.id,
      input,
      this.requestId(),
    );
  }

  @Post(':id/image-confirm')
  @HttpCode(200)
  @ApiEnvelopeResponse(MenuItemResponseDto)
  @ApiOperation({
    operationId: 'confirmMenuImage',
    summary: 'Verify and attach a menu image',
  })
  confirmImage(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuItemIdParamsSchema }) params: { id: string },
    @Body({ schema: imageConfirmSchema }) input: ImageConfirmInput,
  ) {
    return this.menuService.confirmImage(
      actor,
      params.id,
      input,
      this.requestId(),
    );
  }

  @Delete(':id/image')
  @HttpCode(200)
  @ApiEnvelopeResponse(ActionResultDto)
  @ApiOperation({
    operationId: 'removeMenuImage',
    summary: 'Remove a menu image',
  })
  removeImage(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuItemIdParamsSchema }) params: { id: string },
  ) {
    return this.menuService.removeImage(actor, params.id, this.requestId());
  }

  private requestId() {
    return requestContext.getStore()?.requestId ?? null;
  }
}

@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@ApiTags('Menu Options')
@Controller('menu-option-groups')
export class MenuOptionGroupController {
  constructor(private readonly menuOptionService: MenuOptionService) {}

  @Patch(':id')
  @ApiEnvelopeResponse(MenuOptionGroupResponseDto)
  @ApiOperation({
    operationId: 'updateMenuOptionGroup',
    summary: 'Update a menu option group',
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuOptionGroupIdParamsSchema }) params: { id: string },
    @Body({ schema: menuOptionGroupUpdateSchema })
    input: MenuOptionGroupUpdateInput,
  ) {
    return this.menuOptionService.updateOptionGroup(
      actor,
      params.id,
      input,
      this.requestId(),
    );
  }

  @Post(':groupId/choices')
  @ApiEnvelopeResponse(MenuOptionChoiceResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'createMenuOptionChoice',
    summary: 'Create a menu option choice',
  })
  createChoice(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuOptionChoiceGroupParamsSchema })
    params: { groupId: string },
    @Body({ schema: menuOptionChoiceCreateSchema })
    input: MenuOptionChoiceCreateInput,
  ) {
    return this.menuOptionService.createOptionChoice(
      actor,
      params.groupId,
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
@Roles(UserRole.ADMIN)
@ApiTags('Menu Options')
@Controller('menu-option-choices')
export class MenuOptionChoiceController {
  constructor(private readonly menuOptionService: MenuOptionService) {}

  @Patch(':id')
  @ApiEnvelopeResponse(MenuOptionChoiceResponseDto)
  @ApiOperation({
    operationId: 'updateMenuOptionChoice',
    summary: 'Update a menu option choice',
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: menuOptionChoiceIdParamsSchema }) params: { id: string },
    @Body({ schema: menuOptionChoiceUpdateSchema })
    input: MenuOptionChoiceUpdateInput,
  ) {
    return this.menuOptionService.updateOptionChoice(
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
