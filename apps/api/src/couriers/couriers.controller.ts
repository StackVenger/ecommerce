import { Body, Controller, Get, Param, ParseEnumPipe, Post, Put, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CourierName } from '@prisma/client';

import { CourierConfigService } from './courier-config.service';
import { CourierHistoryService } from './courier-history.service';
import { UpdateCourierDto } from './dto/update-courier.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuditLog } from '../common/audit/audit-log.decorator';

/**
 * `courier` params are typed string: Swagger cannot describe a Prisma enum
 * and stops the API from starting. ParseEnumPipe still checks the value.
 * Custom staff roles are limited further by common/auth/permissions.ts.
 */
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class CouriersController {
  constructor(
    private readonly configs: CourierConfigService,
    private readonly history: CourierHistoryService,
  ) {}

  /** GET /admin/couriers: settings of both couriers, keys masked. */
  @Get('couriers')
  async list() {
    return { data: await this.configs.list() };
  }

  /** PUT /admin/couriers/PATHAO. The body holds keys, so it is not audited. */
  @Put('couriers/:courier')
  @AuditLog({ entity: 'CourierConfiguration', skipBody: true })
  async update(
    @Param('courier', new ParseEnumPipe(CourierName)) courier: string,
    @Body() dto: UpdateCourierDto,
  ) {
    return { data: await this.configs.update(courier as CourierName, dto) };
  }

  /** POST /admin/couriers/PATHAO/test */
  @Post('couriers/:courier/test')
  // Steadfast blocks an account for an hour after ten wrong-key calls in 5 minutes.
  @Throttle({ default: { limit: 6, ttl: 5 * 60_000 } })
  @AuditLog({ entity: 'CourierConfiguration', action: 'TEST', skipBody: true })
  async test(@Param('courier', new ParseEnumPipe(CourierName)) courier: string) {
    return { data: await this.configs.test(courier as CourierName) };
  }

  /** GET /admin/orders/:id/courier-history: saved results only. */
  @Get('orders/:id/courier-history')
  async forOrder(@Param('id') id: string) {
    return { data: await this.history.overviewForOrder(id) };
  }

  /** POST /admin/orders/:id/courier-history/refresh: asks both couriers now. */
  @Post('orders/:id/courier-history/refresh')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @AuditLog({ entity: 'Order', action: 'COURIER_CHECK', skipBody: true })
  async refresh(@Param('id') id: string) {
    return { data: await this.history.refreshForOrder(id) };
  }

  /** GET /admin/dashboard/courier-history */
  @Get('dashboard/courier-history')
  async summary() {
    return { data: await this.history.summary() };
  }
}
