import { ForbiddenException } from '@nestjs/common';

import {
  AdminUsersService,
  assertCanChangeStatus,
  assertCanDeleteUser,
  assertNotSelf,
} from '../users.service';

const admin = { id: 'a1', role: 'ADMIN' };
const superAdmin = { id: 's1', role: 'SUPER_ADMIN' };

describe('who may delete or deactivate an account', () => {
  it('admins cannot delete accounts at all', () => {
    expect(() => assertCanDeleteUser({ id: 'c1', role: 'CUSTOMER', orderCount: 0 }, admin)).toThrow(
      /Only a super admin/,
    );
  });

  it('a super admin deletes accounts without orders, other super admins too', () => {
    expect(() =>
      assertCanDeleteUser({ id: 'c1', role: 'CUSTOMER', orderCount: 0 }, superAdmin),
    ).not.toThrow();
    expect(() =>
      assertCanDeleteUser({ id: 's2', role: 'SUPER_ADMIN', orderCount: 0 }, superAdmin),
    ).not.toThrow();
  });

  it('nobody deletes an account with orders', () => {
    expect(() =>
      assertCanDeleteUser({ id: 'c1', role: 'CUSTOMER', orderCount: 2 }, superAdmin),
    ).toThrow(/2 orders, so it can’t be deleted/);
  });

  it('nobody deletes or deactivates themselves', () => {
    expect(() =>
      assertCanDeleteUser({ id: 's1', role: 'SUPER_ADMIN', orderCount: 0 }, superAdmin),
    ).toThrow(ForbiddenException);
    expect(() => assertNotSelf('s1', superAdmin, 'deactivate')).toThrow(/your own account/);
    expect(() => assertNotSelf('c1', superAdmin, 'deactivate')).not.toThrow();
  });

  it('admins deactivate customers only; super admins anyone but themselves', () => {
    expect(() => assertCanChangeStatus({ id: 'c1', role: 'CUSTOMER' }, admin)).not.toThrow();
    expect(() => assertCanChangeStatus({ id: 'a2', role: 'ADMIN' }, admin)).toThrow(
      /customer accounts only/,
    );
    expect(() => assertCanChangeStatus({ id: 'v1', role: 'VENDOR' }, admin)).toThrow(
      /customer accounts only/,
    );
    expect(() => assertCanChangeStatus({ id: 'a2', role: 'ADMIN' }, superAdmin)).not.toThrow();
    expect(() =>
      assertCanChangeStatus({ id: 's2', role: 'SUPER_ADMIN' }, superAdmin),
    ).not.toThrow();
    expect(() => assertCanChangeStatus({ id: 's1', role: 'SUPER_ADMIN' }, superAdmin)).toThrow(
      /your own account/,
    );
  });

  it('toggleActive refuses an admin account for an admin', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'a2', role: 'ADMIN', status: 'ACTIVE' }),
        update: jest.fn(),
      },
    };
    const service = new AdminUsersService(prisma as any);
    await expect(service.toggleActive('a2', admin)).rejects.toThrow(/customer accounts only/);
    expect(prisma.user.update).not.toHaveBeenCalled();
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

  it('refuses when an order arrives between the check and the delete', async () => {
    const tx = {
      order: { count: jest.fn().mockResolvedValue(1) },
      review: { deleteMany: jest.fn() },
      user: { delete: jest.fn() },
    };
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'c1',
          email: 'c@x.com',
          role: 'CUSTOMER',
          _count: { orders: 0 },
        }),
      },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    const service = new AdminUsersService(prisma as any);
    await expect(service.remove('c1', superAdmin)).rejects.toThrow(/can’t be deleted/);
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it('deletes an account without orders', async () => {
    const tx = {
      order: { count: jest.fn().mockResolvedValue(0) },
      review: { deleteMany: jest.fn() },
      user: { delete: jest.fn() },
    };
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'c1',
          email: 'c@x.com',
          role: 'CUSTOMER',
          _count: { orders: 0 },
        }),
      },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    const service = new AdminUsersService(prisma as any);
    await expect(service.remove('c1', superAdmin)).resolves.toEqual({ deleted: true, id: 'c1' });
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
  });
});
