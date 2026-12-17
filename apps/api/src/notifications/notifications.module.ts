import { Module } from '@nestjs/common';

import { AdminNotificationsStreamController } from './admin-notifications-stream.controller';
import { AdminNotificationsController } from './admin-notifications.controller';
import { NotificationsStreamService } from './notifications-stream.service';
import { NotificationsService } from './notifications.service';

@Module({
  controllers: [AdminNotificationsController, AdminNotificationsStreamController],
  providers: [NotificationsService, NotificationsStreamService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
