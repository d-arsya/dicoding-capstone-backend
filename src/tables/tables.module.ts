import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { RestaurantModule } from '../restaurant/restaurant.module.js';
import { RestaurantTableEntity } from './entities/restaurant-table.entity.js';
import {
  PublicTablesController,
  TablesController,
} from './tables.controller.js';
import { TablesService } from './tables.service.js';

@Module({
  imports: [
    AuthModule,
    RestaurantModule,
    TypeOrmModule.forFeature([RestaurantTableEntity]),
  ],
  controllers: [TablesController, PublicTablesController],
  providers: [TablesService],
})
export class TablesModule {}
