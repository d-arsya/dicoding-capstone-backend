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
import { InventoryShortageEntity } from './entities/inventory-shortage.entity.js';
import { StockOpnameEntity } from './entities/stock-opname.entity.js';
import { StockOpnameLineEntity } from './entities/stock-opname-line.entity.js';
import {
  IngredientController,
  InventoryForecastController,
  MenuRecipeController,
  PurchaseController,
  StockBatchController,
  StockLedgerController,
} from './inventory.controller.js';
import { InventoryForecastService } from './inventory-forecast.service.js';
import { InventoryService } from './inventory.service.js';
import { IngredientService } from './ingredient.service.js';
import { PurchaseService } from './purchase.service.js';
import { RecipeService } from './recipe.service.js';
import { StockOpnameController } from './stock-opname.controller.js';
import { StockOpnameService } from './stock-opname.service.js';
import { IdempotencyRecordEntity } from '../orders/entities/idempotency-record.entity.js';
import { UserEntity } from '../auth/entities/user.entity.js';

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
      InventoryShortageEntity,
      StockOpnameEntity,
      StockOpnameLineEntity,
      IdempotencyRecordEntity,
      UserEntity,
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
    InventoryForecastController,
    PurchaseController,
    StockBatchController,
    StockLedgerController,
    StockOpnameController,
    MenuRecipeController,
  ],
  providers: [
    InventoryService,
    IngredientService,
    InventoryForecastService,
    PurchaseService,
    RecipeService,
    StockOpnameService,
  ],
  exports: [InventoryService],
})
export class InventoryModule {}
