import { ForbiddenException } from '@nestjs/common';

import { AdminUsersService, assertCanDeleteUser, assertNotSelf } from '../users.service';

const admin = { id: 'a1', role: 'ADMIN' };
const superAdmin = { id: 's1', role: 'SUPER_ADMIN' };

describe('who may delete or deactivate an account', () => {
  it('lets an admin delete only accounts without orders', () => {
    expect(() =>
      assertCanDeleteUser({ id: 'c1', role: 'CUSTOMER', orderCount: 0 }, admin),
    ).not.toThrow();
    expect(() => assertCanDeleteUser({ id: 'c1', role: 'CUSTOMER', orderCount: 2 }, admin)).toThrow(
      /2 orders.*Deactivate it instead/,
    );
  });

  it('lets a super admin delete anyone, other super admins too, but not themselves', () => {
    expect(() =>
      assertCanDeleteUser({ id: 'c1', role: 'CUSTOMER', orderCount: 5 }, superAdmin),
    ).not.toThrow();
    expect(() =>
      assertCanDeleteUser({ id: 's2', role: 'SUPER_ADMIN', orderCount: 0 }, superAdmin),
    ).not.toThrow();
    expect(() =>
      assertCanDeleteUser({ id: 's1', role: 'SUPER_ADMIN', orderCount: 0 }, superAdmin),
    ).toThrow(ForbiddenException);
  });

  it('never lets an admin delete a super admin', () => {
    expect(() =>
      assertCanDeleteUser({ id: 's2', role: 'SUPER_ADMIN', orderCount: 0 }, admin),
    ).toThrow(ForbiddenException);
  });

  it('blocks deactivating yourself', () => {
    expect(() => assertNotSelf('s1', superAdmin, 'deactivate')).toThrow(/your own account/);
    expect(() => assertNotSelf('c1', superAdmin, 'deactivate')).not.toThrow();
  });

  it('toggleActive refuses your own account', async () => {
    const prisma = {
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 's1', role: 'SUPER_ADMIN', status: 'ACTIVE' }),
        update: jest.fn(),
      },
    };
    const service = new AdminUsersService(prisma as any);
    await expect(service.toggleActive('s1', superAdmin)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('keeps the orders of a deleted customer, with their contact details', async () => {
    const tx = {
      order: { updateMany: jest.fn() },
      address: { updateMany: jest.fn() },
      review: { deleteMany: jest.fn() },
      user: { delete: jest.fn() },
    };
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'c1',
          email: 'c@x.com',
          role: 'CUSTOMER',
          firstName: 'Rahim',
          lastName: 'Uddin',
          phone: '01700000000',
          _count: { orders: 3 },
        }),
      },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    const service = new AdminUsersService(prisma as any);
    await service.remove('c1', superAdmin);
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { userId: 'c1', guestEmail: null },
      data: { guestEmail: 'c@x.com' },
    });
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { userId: 'c1', guestFullName: null },
      data: { guestFullName: 'Rahim Uddin' },
    });
    expect(tx.address.updateMany).toHaveBeenCalled();
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
    expect(JSON.stringify(tx)).not.toContain('order.deleteMany');
  });
});
