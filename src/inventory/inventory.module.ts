import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { MenuItemEntity } from '../catalog/entities/menu-item.entity.js';
import { MenuOptionChoiceEntity } from '../catalog/entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from '../catalog/entities/menu-option-group.entity.js';
import { RestaurantModule } from '../restaurant/restaurant.module.js';
import { IngredientEntity } from './entities/ingredient.entity.js';
import { MenuRecipeComponentEntity } from './entities/menu-recipe-component.entity.js';
import { MenuRecipeEntity } from './entities/menu-recipe.entity.js';
import { MenuRecipeOptionAdjustmentEntity } from './entities/menu-recipe-option-adjustment.entity.js';
import { OrderItemIngredientSnapshotEntity } from './entities/order-item-ingredient-snapshot.entity.js';
import { PurchaseItemEntity } from './entities/purchase-item.entity.js';
import { PurchaseEntity } from './entities/purchase.entity.js';
import { StockBatchEntity } from './entities/stock-batch.entity.js';
import { StockLedgerEntryEntity } from './entities/stock-ledger-entry.entity.js';
import {
  IngredientController,
  MenuRecipeController,
  PurchaseController,
  StockBatchController,
  StockLedgerController,
} from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';

@Module({
  imports: [
    AuthModule,
    RestaurantModule,
    TypeOrmModule.forFeature([
      IngredientEntity,
      PurchaseEntity,
      PurchaseItemEntity,
      StockBatchEntity,
      StockLedgerEntryEntity,
      MenuRecipeEntity,
      MenuRecipeComponentEntity,
      MenuRecipeOptionAdjustmentEntity,
      OrderItemIngredientSnapshotEntity,
      MenuItemEntity,
      MenuOptionChoiceEntity,
      MenuOptionGroupEntity,
    ]),
  ],
  controllers: [
    IngredientController,
    PurchaseController,
    StockBatchController,
    StockLedgerController,
    MenuRecipeController,
  ],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
