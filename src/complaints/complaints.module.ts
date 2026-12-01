import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import {
  CashierComplaintsController,
  ComplaintsController,
} from './complaints.controller.js';
import { ComplaintsService } from './complaints.service.js';

@Module({
  imports: [AuthModule],
  controllers: [CashierComplaintsController, ComplaintsController],
  providers: [ComplaintsService],
  exports: [ComplaintsService],
})
export class ComplaintsModule {}
