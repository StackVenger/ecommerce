import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';

import { BlacklistService } from './blacklist.service';
import { DeviceCookieService } from './device-cookie.service';
import { OrderLimitsService } from './order-limits.service';
import { OrderSecurityService } from './order-security.service';
import { SecurityAdminService } from './security-admin.service';
import { SecurityEventsService } from './security-events.service';
import { SecurityRedisService } from './security-redis.service';
import { SecuritySettingsService } from './security-settings.service';
import { CheckoutSecurityController, SecurityController } from './security.controller';
import { TurnstileService } from './turnstile.service';

@Module({
  // The existing email queue is registered only for its Redis connection.
  imports: [BullModule.registerQueue({ name: 'email' })],
  controllers: [CheckoutSecurityController, SecurityController],
  providers: [
    BlacklistService,
    DeviceCookieService,
    OrderLimitsService,
    OrderSecurityService,
    SecurityAdminService,
    SecurityEventsService,
    SecurityRedisService,
    SecuritySettingsService,
    TurnstileService,
  ],
  exports: [DeviceCookieService, OrderSecurityService, SecurityRedisService],
})
export class SecurityModule {}
