import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';

import { AdminModule } from './admin/admin.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BannersModule } from './banners/banners.module';
import { BrandsModule } from './brands/brands.module';
import { CartModule } from './cart/cart.module';
import { CategoriesModule } from './categories/categories.module';
import { ChatModule } from './chat/chat.module';
import { ClientReviewsModule } from './client-reviews/client-reviews.module';
import { AuditInterceptor } from './common/audit/audit.interceptor';
import { PermissionsInterceptor } from './common/auth/permissions.interceptor';
import { ClientThrottlerGuard } from './common/http/client-throttler.guard';
import { RevalidateModule } from './common/revalidate/revalidate.module';
import { CouponsModule } from './coupons/coupons.module';
import { CouriersModule } from './couriers/couriers.module';
import { EmailModule } from './email/email.module';
import { EmailTemplatesModule } from './email-templates/email-templates.module';
import { HealthModule } from './health/health.module';
import { MenusModule } from './menus/menus.module';
import { NewsletterModule } from './newsletter/newsletter.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrdersModule } from './orders/orders.module';
import { PagesModule } from './pages/pages.module';
import { PaymentModule } from './payment/payment.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProductQuestionsModule } from './product-questions/product-questions.module';
import { ProductsModule } from './products/products.module';
import { ReviewsModule } from './reviews/reviews.module';
import { SearchModule } from './search/search.module';
import { SecurityModule } from './security/security.module';
import { SettingsModule } from './settings/settings.module';
import { ShippingMethodsModule } from './shipping-methods/shipping-methods.module';
import { ThemeModule } from './theme/theme.module';
import { TrackingModule } from './tracking/tracking.module';
import { UploadModule } from './upload/upload.module';
import { UsersModule } from './users/users.module';
import { WishlistModule } from './wishlist/wishlist.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
      cache: true,
      expandVariables: true,
    }),
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        redis: config.get<string>('REDIS_URL', 'redis://localhost:6379'),
      }),
    }),
    // Global rate limits. Admin mutations don't need protection — the
    // JwtAuthGuard already stops unauthenticated abuse — but the public
    // catalog + settings + theme endpoints are hot paths that benefit
    // from a sane default cap. Individual controllers can tighten or
    // loosen with @Throttle(); @SkipThrottle() opts out entirely.
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000, // 1 minute
        limit: 120, // 120 req/min per IP; plenty for a browsing user
      },
    ]),
    NotificationsModule,
    PrismaModule,
    RevalidateModule,
    AdminModule,
    AuditModule,
    AuthModule,
    BannersModule,
    ClientReviewsModule,
    BrandsModule,
    CartModule,
    ChatModule,
    CategoriesModule,
    CouponsModule,
    CouriersModule,
    EmailModule,
    EmailTemplatesModule,
    HealthModule,
    MenusModule,
    NewsletterModule,
    OrdersModule,
    PagesModule,
    PaymentModule,
    ProductsModule,
    ProductQuestionsModule,
    ReviewsModule,
    SearchModule,
    SecurityModule,
    SettingsModule,
    ShippingMethodsModule,
    ThemeModule,
    UploadModule,
    TrackingModule,
    UsersModule,
    WishlistModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Global ThrottlerGuard so every endpoint picks up the default
    // cap. Individual routes that need different behaviour use the
    // @Throttle / @SkipThrottle decorators.
    { provide: APP_GUARD, useClass: ClientThrottlerGuard },
    // Global AuditInterceptor: any handler decorated with @AuditLog
    // lands an AuditLog row on successful completion. No-op for
    // everything else.
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    // Custom staff roles: limits admins to their role's permissions.
    { provide: APP_INTERCEPTOR, useClass: PermissionsInterceptor },
  ],
})
export class AppModule {}
