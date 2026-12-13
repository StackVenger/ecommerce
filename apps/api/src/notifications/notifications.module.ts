import { Module } from '@nestjs/common';

import { AdminNotificationsController } from './admin-notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  controllers: [AdminNotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
