import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { NotificationType, Prisma } from '@prisma/client';

import {
  QUESTION_CREATED,
  type QuestionCreatedEvent,
  REVIEW_CREATED,
  type ReviewCreatedEvent,
} from './notification-events';
import { Permission } from '../admin/dto/role.dto';
import { PrismaService } from '../prisma/prisma.service';

/** What the admin panel shows for one notification. */
export interface AdminNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  createdAt: Date;
}

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * In-app notifications for store staff (the bell in the admin top bar).
 * Each admin gets their own copy, so read/unread is per person. Only staff
 * allowed to see the thing are notified: super admins, admins without a
 * staff role, and admins whose staff role has the matching permission.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  @OnEvent(REVIEW_CREATED, { async: true })
  async onReviewCreated(event: ReviewCreatedEvent): Promise<void> {
    await this.notifyStaff(Permission.REVIEWS_VIEW, {
      type: NotificationType.REVIEW,
      title: `New ${event.rating}★ review on ${truncate(event.productName, 60)}`,
      message: `${event.authorName} left a review waiting for approval.`,
      data: { link: '/admin/reviews', reviewId: event.reviewId, productId: event.productId },
    });
  }

  @OnEvent(QUESTION_CREATED, { async: true })
  async onQuestionCreated(event: QuestionCreatedEvent): Promise<void> {
    await this.notifyStaff(Permission.PRODUCTS_VIEW, {
      type: NotificationType.PRODUCT_QUESTION,
      title: `New question on ${truncate(event.productName, 60)}`,
      message: `${event.authorName}: "${truncate(event.question, 120)}"`,
      data: { link: '/admin/questions', questionId: event.questionId, productId: event.productId },
    });
  }

  /** Create one notification per staff member allowed to see it. Never throws. */
  async notifyStaff(
    permission: Permission,
    note: { type: NotificationType; title: string; message: string; data: Prisma.InputJsonValue },
  ): Promise<number> {
    try {
      const staff = await this.prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          OR: [
            { role: 'SUPER_ADMIN' },
            { role: 'ADMIN', staffRoleId: null },
            { role: 'ADMIN', staffRole: { permissions: { has: permission } } },
          ],
        },
        select: { id: true },
      });
      if (staff.length === 0) {
        return 0;
      }
      const { count } = await this.prisma.notification.createMany({
        data: staff.map((s) => ({ userId: s.id, ...note })),
      });
      return count;
    } catch (err) {
      // A notification must never break the customer's review or question.
      this.logger.error(`Could not create notifications: ${(err as Error).message}`);
      return 0;
    }
  }

  async listForUser(userId: string, limit = 20) {
    const take = Math.min(Math.max(limit, 1), 50);
    const [rows, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take,
      }),
      this.prisma.notification.count({ where: { userId, isRead: false } }),
    ]);
    const items: AdminNotification[] = rows.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.message,
      link:
        n.data && typeof n.data === 'object' && 'link' in n.data
          ? String((n.data as { link?: unknown }).link ?? '') || null
          : null,
      isRead: n.isRead,
      createdAt: n.createdAt,
    }));
    return { items, unreadCount };
  }

  async unreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({ where: { userId, isRead: false } });
  }

  async markRead(userId: string, id: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, userId },
      data: { isRead: true, readAt: new Date() },
    });
    if (count === 0) {
      throw new NotFoundException('Notification not found');
    }
    return { id, isRead: true };
  }

  async markAllRead(userId: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updated: count };
  }
}
