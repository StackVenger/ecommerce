import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { RolesController } from '../../../admin/roles.controller';
import { AdminUsersController } from '../../../admin/users.controller';
import { AuditController } from '../../../audit/audit.controller';
import { ReviewsAdminController } from '../../../reviews/reviews-admin.controller';
import { SettingsController } from '../../../settings/settings.controller';
import { ROLES_KEY } from '../../decorators/roles.decorator';
import { RolesGuard, isAdminPath } from '../roles.guard';

/**
 * A customer token must never pass an admin route. These controllers were
 * once guarded by RolesGuard without any @Roles(), which let customers in.
 */
describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  function context(path: string, role: string | null, handlerRoles?: string[]) {
    const handler = () => undefined;
    class Ctl {}
    if (handlerRoles) {
      Reflect.defineMetadata(ROLES_KEY, handlerRoles, handler);
    }
    const request = { route: { path }, user: role ? { id: 'u1', role } : undefined };
    return {
      getHandler: () => handler,
      getClass: () => Ctl,
      switchToHttp: () => ({ getRequest: () => request }),
    } as any;
  }

  it('blocks a customer on an admin route that declares no roles', () => {
    expect(() => guard.canActivate(context('/api/v1/admin/settings', 'CUSTOMER'))).toThrow(
      ForbiddenException,
    );
  });

  it('allows an admin on an admin route that declares no roles', () => {
    expect(guard.canActivate(context('/api/v1/admin/settings', 'ADMIN'))).toBe(true);
    expect(guard.canActivate(context('/api/v1/admin/settings', 'SUPER_ADMIN'))).toBe(true);
  });

  it('still allows customers on non-admin routes without roles', () => {
    expect(guard.canActivate(context('/api/v1/orders', 'CUSTOMER'))).toBe(true);
  });

  it('enforces declared roles', () => {
    expect(() => guard.canActivate(context('/api/v1/products', 'CUSTOMER', ['ADMIN']))).toThrow(
      ForbiddenException,
    );
    expect(guard.canActivate(context('/api/v1/products', 'ADMIN', ['ADMIN']))).toBe(true);
  });

  it('recognises admin paths by segment only', () => {
    expect(isAdminPath({ route: { path: '/api/v1/admin/users/:id' } })).toBe(true);
    expect(isAdminPath({ originalUrl: '/api/v1/payment/admin/refund/x?y=1' })).toBe(true);
    expect(isAdminPath({ route: { path: '/api/v1/administrators-guide' } })).toBe(false);
  });

  it.each([
    RolesController,
    AdminUsersController,
    AuditController,
    ReviewsAdminController,
    SettingsController,
  ])('%p declares admin roles at class level', (controller) => {
    expect(Reflect.getMetadata(ROLES_KEY, controller)).toEqual(['ADMIN', 'SUPER_ADMIN']);
  });
});
