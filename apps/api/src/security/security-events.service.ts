import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma, SecurityEventType } from '@prisma/client';

import { withDefaults } from './security-config';
import { PrismaService } from '../prisma/prisma.service';

export interface Actor {
  id: string;
  name: string;
}

/** Security activity log. Writing it never breaks the request it describes. */
@Injectable()
export class SecurityEventsService {
  private readonly logger = new Logger(SecurityEventsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(
    type: SecurityEventType,
    reason: string,
    data: Omit<Prisma.SecurityEventCreateInput, 'type' | 'reason'> = {},
  ): Promise<void> {
    try {
      await this.prisma.securityEvent.create({
        data: {
          ...data,
          type,
          reason: reason.slice(0, 2000),
          userAgent: data.userAgent?.slice(0, 500),
        },
      });
    } catch (err) {
      this.logger.error(`Could not write a ${type} event: ${(err as Error).message}`);
    }
  }

  /** Personal data is not kept longer than the admin chose. */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async cleanUp(): Promise<void> {
    try {
      const row = await this.prisma.securitySettings.findUnique({ where: { id: 'default' } });
      const days = withDefaults(row?.config).logRetentionDays;
      const { count } = await this.prisma.securityEvent.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - days * 24 * 60 * 60_000) } },
      });
      if (count > 0) {
        this.logger.log(`Removed ${count} security events older than ${days} days`);
      }
    } catch (err) {
      this.logger.error(`Security log clean-up failed: ${(err as Error).message}`);
    }
  }
}
