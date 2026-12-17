import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { NotificationsStreamService } from './notifications-stream.service';
import { NotificationsService } from './notifications.service';
import { AuthenticatedUser, CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';

/** The signed-in admin's own notifications (bell in the admin top bar). */
@Controller('admin/notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminNotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly stream: NotificationsStreamService,
  ) {}

  /**
   * POST /admin/notifications/stream-ticket — a one-time ticket (valid 60 s)
   * for opening the live stream, which a browser can't send a token to.
   */
  @Post('stream-ticket')
  @HttpCode(HttpStatus.OK)
  streamTicket(@CurrentUser() user: AuthenticatedUser) {
    return { data: { ticket: this.stream.issueTicket(user.id) } };
  }

  /** GET /admin/notifications?limit=20 — newest first, with the unread count */
  @Get()
  async list(@CurrentUser() user: AuthenticatedUser, @Query('limit') limit?: string) {
    return { data: await this.notifications.listForUser(user.id, Number(limit) || 20) };
  }

  /** GET /admin/notifications/unread-count — for the badge */
  @Get('unread-count')
  async unread(@CurrentUser() user: AuthenticatedUser) {
    return { data: { unreadCount: await this.notifications.unreadCount(user.id) } };
  }

  /** PATCH /admin/notifications/read-all */
  @Patch('read-all')
  async markAllRead(@CurrentUser() user: AuthenticatedUser) {
    return { data: await this.notifications.markAllRead(user.id) };
  }

  /** PATCH /admin/notifications/:id/read */
  @Patch(':id/read')
  async markRead(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return { data: await this.notifications.markRead(user.id, id) };
  }
}
