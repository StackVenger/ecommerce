import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

import { NotificationsStreamService } from './notifications-stream.service';

import type { Request, Response } from 'express';

/**
 * GET /admin/notifications/stream?ticket=… — the admin panel's live event
 * stream (Server-Sent Events). The ticket comes from POST
 * /admin/notifications/stream-ticket, which requires an admin login.
 */
@Controller('admin/notifications')
export class AdminNotificationsStreamController {
  constructor(private readonly stream: NotificationsStreamService) {}

  @Get('stream')
  @SkipThrottle()
  open(@Query('ticket') ticket: string | undefined, @Req() req: Request, @Res() res: Response) {
    const userId = this.stream.redeem(ticket);
    if (!userId) {
      res.status(401).json({ statusCode: 401, message: 'Stream ticket is missing or expired' });
      return;
    }
    this.stream.open(userId, res, (cleanup) => req.on('close', cleanup));
  }
}
