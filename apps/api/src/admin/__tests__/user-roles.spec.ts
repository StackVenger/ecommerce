import { ForbiddenException } from '@nestjs/common';

import { AdminUsersService, assertCanGrantRole, assertCanManageUser } from '../users.service';

/** Any admin could create a super admin from Admin > Users. */
describe('admin user roles', () => {
  it('lets admins create customers and vendors only', () => {
    expect(() => assertCanGrantRole('CUSTOMER', 'ADMIN')).not.toThrow();
    expect(() => assertCanGrantRole('VENDOR', 'ADMIN')).not.toThrow();
    expect(() => assertCanGrantRole('ADMIN', 'ADMIN')).toThrow(ForbiddenException);
    expect(() => assertCanGrantRole('SUPER_ADMIN', 'ADMIN')).toThrow(ForbiddenException);
    expect(() => assertCanGrantRole('ADMIN', 'SUPER_ADMIN')).not.toThrow();
  });

  it('creates a verified, active user with a lowercase email', async () => {
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }) => ({ id: 'u1', ...data })),
      },
    };
    const service = new AdminUsersService(prisma as any);
    await service.create(
      {
        firstName: 'New',
        lastName: 'Staff',
        email: 'New.Staff@Example.com',
        password: 'Passw0rdX',
        role: 'CUSTOMER' as any,
      },
      'ADMIN',
    );
    expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({
      email: 'new.staff@example.com',
      status: 'ACTIVE',
      emailVerified: true,
    });
  });

  it('stops a staff-role admin from touching admin accounts', () => {
    const limited = { role: 'ADMIN', staffPermissions: ['users:edit'] };
    expect(() => assertCanManageUser('ADMIN', limited)).toThrow(ForbiddenException);
    expect(() => assertCanManageUser('SUPER_ADMIN', limited)).toThrow(ForbiddenException);
    expect(() => assertCanManageUser('CUSTOMER', limited)).not.toThrow();
    expect(() =>
      assertCanManageUser('SUPER_ADMIN', { role: 'ADMIN', staffPermissions: null }),
    ).toThrow(ForbiddenException);
    expect(() => assertCanManageUser('ADMIN', { role: 'SUPER_ADMIN' })).not.toThrow();
  });

  it('resets a password, signs the user out, and protects admin accounts', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'u1', role: 'CUSTOMER', _count: {} }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const service = new AdminUsersService(prisma as any);
    await service.resetPassword('u1', 'NewPassw0rd', { role: 'ADMIN', staffPermissions: null });
    const data = prisma.user.update.mock.calls[0][0].data;
    expect(data.refreshToken).toBeNull();
    expect(data.password).not.toBe('NewPassw0rd');

    prisma.user.findUnique.mockResolvedValue({ id: 'u2', role: 'SUPER_ADMIN', _count: {} });
    await expect(
      service.resetPassword('u2', 'NewPassw0rd', { role: 'ADMIN', staffPermissions: null }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
