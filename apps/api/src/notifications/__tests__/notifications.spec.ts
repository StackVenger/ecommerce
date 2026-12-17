import { NotFoundException } from '@nestjs/common';

import { NotificationsService } from '../notifications.service';

/** New reviews and questions appear in the admin notification panel. */
describe('NotificationsService', () => {
  function build() {
    const prisma = {
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'a1' }, { id: 'a2' }]) },
      notification: {
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    return { service: new NotificationsService(prisma as any, { send: jest.fn() } as any), prisma };
  }

  it('notifies every staff member who may see reviews about a new review', async () => {
    const { service, prisma } = build();
    await service.onReviewCreated({
      reviewId: 'r1',
      productId: 'p1',
      productName: 'Casio W-800H',
      rating: 5,
      authorName: 'Rizwan S.',
    });
    const where = prisma.user.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { role: 'SUPER_ADMIN' },
      { role: 'ADMIN', staffRoleId: null },
      { role: 'ADMIN', staffRole: { permissions: { has: 'reviews:view' } } },
    ]);
    const rows = prisma.notification.createMany.mock.calls[0][0].data;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      userId: 'a1',
      type: 'REVIEW',
      title: 'New 5★ review on Casio W-800H',
      data: { link: '/admin/reviews', reviewId: 'r1', productId: 'p1' },
    });
  });

  it('notifies about a new product question', async () => {
    const { service, prisma } = build();
    await service.onQuestionCreated({
      questionId: 'q1',
      productId: 'p1',
      productName: 'Casio W-800H',
      question: 'Is this water resistant?',
      authorName: 'Rizwan S.',
    });
    expect(prisma.notification.createMany.mock.calls[0][0].data[0]).toMatchObject({
      type: 'PRODUCT_QUESTION',
      message: 'Rizwan S.: "Is this water resistant?"',
      data: { link: '/admin/questions' },
    });
  });

  it('never throws, so a failure cannot block the customer', async () => {
    const { service, prisma } = build();
    prisma.user.findMany.mockRejectedValue(new Error('db down'));
    await expect(
      service.notifyStaff('reviews:view' as any, {
        type: 'REVIEW' as any,
        title: 't',
        message: 'm',
        data: {},
      }),
    ).resolves.toBe(0);
  });

  it("only marks the signed-in admin's own notification as read", async () => {
    const { service, prisma } = build();
    await service.markRead('a1', 'n1');
    expect(prisma.notification.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'n1', userId: 'a1' } }),
    );
    prisma.notification.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.markRead('a1', 'someone-elses')).rejects.toBeInstanceOf(NotFoundException);
  });
});
