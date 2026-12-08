import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';

import { HealthController } from './health.controller';

@Module({
  // Registers the existing email queue here so the health check can ping
  // Redis through the same connection the app uses.
  imports: [BullModule.registerQueue({ name: 'email' })],
  controllers: [HealthController],
})
export class HealthModule {}
