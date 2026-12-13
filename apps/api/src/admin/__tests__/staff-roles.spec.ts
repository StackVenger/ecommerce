import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';

import { requiredPermission } from '../../common/auth/permissions';
import { PermissionsInterceptor } from '../../common/auth/permissions.interceptor';
import { Permission } from '../dto/role.dto';
import { RolesService } from '../roles.service';

/** Admin > Roles could not create roles, and permissions were never enforced. */
describe('requiredPermission', () => {
  it('maps admin requests to permissions', () => {
    expect(requiredPermission('GET', '/api/v1/admin/orders?page=2')).toBe(Permission.ORDERS_VIEW);
    expect(requiredPermission('PATCH', '/api/v1/admin/orders/o1/status')).toBe(
      Permission.ORDERS_EDIT,
    );
    expect(requiredPermission('POST', '/api/v1/admin/orders/o1/cancel')).toBe(
      Permission.ORDERS_CANCEL,
    );
    expect(requiredPermission('POST', '/api/v1/products')).toBe(Permission.PRODUCTS_CREATE);
    expect(requiredPermission('DELETE', '/api/v1/categories/c1')).toBe(Permission.PRODUCTS_DELETE);
    expect(requiredPermission('PUT', '/api/v1/admin/settings/PAYMENT')).toBe(
      Permission.SETTINGS_EDIT,
    );
    expect(requiredPermission('POST', '/api/v1/coupons')).toBe(Permission.COUPONS_EDIT);
    expect(requiredPermission('POST', '/api/v1/upload/image')).toContain(Permission.PRODUCTS_EDIT);
    expect(requiredPermission('POST', '/api/v1/payment/admin/refund/:orderId')).toBe(
      Permission.ORDERS_CANCEL,
    );
    expect(requiredPermission('GET', '/API/V1/ADMIN/Orders')).toBe(Permission.ORDERS_VIEW);
    expect(requiredPermission('POST', '/api/v1/admin/something-new')).toBe('deny');
  });
});

describe('PermissionsInterceptor', () => {
  const interceptor = new PermissionsInterceptor(new Reflector());
  const run = (user: object, method: string, url: string) => {
    const context = {
      getHandler: () =>
        function handler() {
          return undefined;
        },
      getClass: () => class Ctrl {},
      switchToHttp: () => ({
        getRequest: () => ({ method, originalUrl: url, route: { path: url }, user }),
      }),
    } as any;
    return () => interceptor.intercept(context, { handle: () => of('ok') });
  };

  it('lets a custom-role admin do only what the role allows', () => {
    const orderDesk = { role: 'ADMIN', staffPermissions: [Permission.ORDERS_VIEW] };
    expect(run(orderDesk, 'GET', '/api/v1/admin/orders')).not.toThrow();
    expect(run(orderDesk, 'PATCH', '/api/v1/admin/orders/o1/status')).toThrow(ForbiddenException);
    expect(run(orderDesk, 'GET', '/api/v1/admin/settings/PAYMENT')).toThrow(ForbiddenException);
    expect(run(orderDesk, 'POST', '/api/v1/admin/unmapped-thing')).toThrow(ForbiddenException);
  });

  it('does not limit super admins or admins without a custom role', () => {
    expect(
      run({ role: 'SUPER_ADMIN', staffPermissions: null }, 'PUT', '/api/v1/admin/settings/X'),
    ).not.toThrow();
    expect(
      run({ role: 'ADMIN', staffPermissions: null }, 'PUT', '/api/v1/admin/settings/X'),
    ).not.toThrow();
  });
});

describe('RolesService custom roles', () => {
  function build(overrides: Record<string, unknown> = {}) {
    const prisma: any = {
      staffRole: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn(),
        create: jest.fn().mockImplementation(({ data }) => ({ id: 'r1', ...data })),
        delete: jest.fn(),
      },
      user: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
      ...overrides,
    };
    return { service: new RolesService(prisma), prisma };
  }

  it('creates a role with known permissions only', async () => {
    const { service } = build();
    const role = await service.create({
      name: ' Order Desk ',
      permissions: ['orders:view', 'orders:view'],
    } as any);
    expect(role).toMatchObject({ name: 'Order Desk', permissions: ['orders:view'] });
    await expect(
      service.create({ name: 'X', permissions: ['everything'] } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses built-in and duplicate names', async () => {
    const { service, prisma } = build();
    await expect(service.create({ name: 'Admin', permissions: [] } as any)).rejects.toBeInstanceOf(
      ConflictException,
    );
    prisma.staffRole.findFirst.mockResolvedValue({ id: 'r0' });
    await expect(
      service.create({ name: 'Order Desk', permissions: [] } as any),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('will not delete a role people still have', async () => {
    const { service, prisma } = build();
    prisma.staffRole.findUnique.mockResolvedValue({ id: 'r1', _count: { users: 2 } });
    await expect(service.remove('r1')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.staffRole.delete).not.toHaveBeenCalled();
  });

  it('gives custom roles to admins only', async () => {
    const { service, prisma } = build();
    prisma.staffRole.findUnique.mockResolvedValue({ id: 'r1' });
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', role: 'CUSTOMER' });
    await expect(service.assignRole('u1', 'r1')).rejects.toBeInstanceOf(BadRequestException);
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', role: 'ADMIN' });
    await service.assignRole('u1', 'r1');
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({ staffRoleId: 'r1' });
  });
});
