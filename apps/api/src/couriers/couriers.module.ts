import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';

import { CourierConfigService } from './courier-config.service';
import { CourierHistoryService } from './courier-history.service';
import {
  COURIER_QUEUE,
  CourierLookupProcessor,
  CourierLookupScheduler,
} from './courier-lookup.processor';
import { CouriersController } from './couriers.controller';
import { PathaoCustomerHistoryService } from './pathao-customer-history.service';
import { SteadfastCustomerHistoryService } from './steadfast-customer-history.service';

@Module({
  imports: [BullModule.registerQueue({ name: COURIER_QUEUE })],
  controllers: [CouriersController],
  providers: [
    PathaoCustomerHistoryService,
    SteadfastCustomerHistoryService,
    CourierConfigService,
    CourierHistoryService,
    CourierLookupScheduler,
    CourierLookupProcessor,
  ],
  exports: [CourierHistoryService],
})
export class CouriersModule {}
