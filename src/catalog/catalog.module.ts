import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { IntegrationModule } from '../integrations/integration.module.js';
import { RestaurantModule } from '../restaurant/restaurant.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { CategoryEntity } from './entities/category.entity.js';
import { MenuItemEntity } from './entities/menu-item.entity.js';
import { MenuOptionChoiceEntity } from './entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from './entities/menu-option-group.entity.js';
import { CatalogService } from './catalog.service.js';
import {
  CategoryController,
  MenuController,
  MenuOptionChoiceController,
  MenuOptionGroupController,
} from './catalog.controller.js';
import {
  CashierCatalogController,
  PublicCatalogController,
} from './public-catalog.controller.js';

@Module({
  imports: [
    AuthModule,
    IntegrationModule,
    RestaurantModule,
    InventoryModule,
    TypeOrmModule.forFeature([
      CategoryEntity,
      MenuItemEntity,
      MenuOptionGroupEntity,
      MenuOptionChoiceEntity,
    ]),
  ],
  controllers: [
    CategoryController,
    MenuController,
    MenuOptionGroupController,
    MenuOptionChoiceController,
    PublicCatalogController,
    CashierCatalogController,
  ],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
