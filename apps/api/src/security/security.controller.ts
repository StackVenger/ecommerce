import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';

import { BlacklistService } from './blacklist.service';
import { DeviceCookieService } from './device-cookie.service';
import {
  AddBlacklistDto,
  BlacklistQueryDto,
  PageQueryDto,
  ReviewOrderDto,
  SecurityQueryDto,
  UpdateBlacklistDto,
} from './dto/security-admin.dto';
import { UpdateSecuritySettingsDto } from './dto/security-settings.dto';
import { SecurityAdminService } from './security-admin.service';
import { Actor } from './security-events.service';
import { SecuritySettingsService } from './security-settings.service';
import { AuthenticatedUser, CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuditLog } from '../common/audit/audit-log.decorator';

const actor = (user: AuthenticatedUser): Actor => ({
  id: user.id,
  name: `${user.firstName} ${user.lastName}`.trim() || user.email,
});

/** For the checkout page. */
@Controller('checkout/security')
export class CheckoutSecurityController {
  constructor(
    private readonly settings: SecuritySettingsService,
    private readonly devices: DeviceCookieService,
  ) {}

  /** GET /checkout/security: CAPTCHA site key (public), and the device cookie. */
  @Get()
  async get(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.devices.identify(req, res);
    res.setHeader('Cache-Control', 'no-store');
    return { data: await this.settings.publicCaptcha() };
  }
}

/** Custom staff roles need security:view / security:edit (common/auth/permissions.ts). */
@Controller('admin/security')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class SecurityController {
  constructor(
    private readonly settings: SecuritySettingsService,
    private readonly admin: SecurityAdminService,
    private readonly blacklist: BlacklistService,
  ) {}

  @Get('settings')
  async getSettings() {
    return { data: await this.settings.view() };
  }

  /** The body can hold the Turnstile secret, so it is not audited; the change log lists what changed. */
  @Put('settings')
  @AuditLog({ entity: 'SecuritySettings', skipBody: true })
  async updateSettings(
    @Body() dto: UpdateSecuritySettingsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return { data: await this.settings.update(dto, actor(user)) };
  }

  @Post('settings/test-captcha')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @AuditLog({ entity: 'SecuritySettings', action: 'TEST', skipBody: true })
  async testCaptcha() {
    return { data: await this.settings.testCaptcha() };
  }

  @Get('overview')
  async overview(@Query() query: SecurityQueryDto) {
    return { data: await this.admin.overview(query) };
  }

  @Get('orders')
  async orders(@Query() query: SecurityQueryDto) {
    return { data: await this.admin.orders(query) };
  }

  @Get('orders/:id')
  async order(@Param('id') id: string) {
    return { data: await this.admin.forOrder(id) };
  }

  @Patch('orders/:id/review')
  @AuditLog({ entity: 'Order', action: 'SECURITY_REVIEW' })
  async review(
    @Param('id') id: string,
    @Body() dto: ReviewOrderDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return { data: await this.admin.review(id, dto, actor(user)) };
  }

  @Get('events')
  async events(@Query() query: SecurityQueryDto) {
    return { data: await this.admin.activity(query) };
  }

  @Get('devices')
  async devices(@Query() query: SecurityQueryDto) {
    return { data: await this.admin.devices(query) };
  }

  @Get('blacklist')
  async listBlacklist(@Query() query: BlacklistQueryDto) {
    return { data: await this.blacklist.list(query) };
  }

  @Get('blacklist/history')
  async blacklistHistory(@Query() query: PageQueryDto) {
    return { data: await this.blacklist.history(query.page, query.limit) };
  }

  @Post('blacklist')
  @AuditLog({ entity: 'SecurityBlacklist' })
  async addToBlacklist(@Body() dto: AddBlacklistDto, @CurrentUser() user: AuthenticatedUser) {
    return { data: await this.blacklist.add(dto, actor(user)) };
  }

  @Patch('blacklist/:id')
  @AuditLog({ entity: 'SecurityBlacklist' })
  async updateBlacklist(
    @Param('id') id: string,
    @Body() dto: UpdateBlacklistDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return { data: await this.blacklist.update(id, dto, actor(user)) };
  }

  @Delete('blacklist/:id')
  @AuditLog({ entity: 'SecurityBlacklist' })
  async removeFromBlacklist(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return { data: await this.blacklist.remove(id, actor(user)) };
  }
}
