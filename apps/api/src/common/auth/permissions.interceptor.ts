import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';

import { ALLOW, DENY, requiredPermission } from './permissions';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';

interface StaffRequest {
  method: string;
  originalUrl?: string;
  url?: string;
  route?: { path?: string };
  user?: { role?: string; staffPermissions?: string[] | null };
}

/**
 * Applies custom staff roles (Admin > Roles). An ADMIN with a custom role
 * may only use the admin endpoints its permissions allow; a SUPER_ADMIN, or
 * an ADMIN without a custom role, is not limited here. Runs after the
 * guards, so the signed-in user is known.
 */
@Injectable()
export class PermissionsInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<StaffRequest>();
    const permissions = req.user?.staffPermissions;
    if (
      req.user?.role !== 'ADMIN' ||
      !Array.isArray(permissions) ||
      !this.isAdminRoute(context, req)
    ) {
      return next.handle();
    }
    // The route Express matched (e.g. /api/v1/admin/orders/:id/status), not
    // the raw URL, so an oddly written URL cannot change the answer.
    const needed = requiredPermission(req.method, req.route?.path ?? '');
    const allowed =
      needed === ALLOW
        ? true
        : needed === DENY
          ? false
          : Array.isArray(needed)
            ? needed.some((p) => permissions.includes(p))
            : permissions.includes(needed);
    if (!allowed) {
      throw new ForbiddenException(
        needed === DENY
          ? 'Your role does not allow this.'
          : `Your role does not allow this (needs "${Array.isArray(needed) ? needed.join('" or "') : needed}").`,
      );
    }
    return next.handle();
  }

  private isAdminRoute(context: ExecutionContext, req: StaffRequest): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const roles = this.reflector.getAllAndOverride<string[] | undefined>(ROLES_KEY, targets);
    if (roles?.includes('ADMIN')) {
      return true;
    }
    const guards = targets.flatMap(
      (t) =>
        (Reflect.getMetadata(GUARDS_METADATA, t) as Array<{ name?: string }> | undefined) ?? [],
    );
    if (guards.some((g) => g?.name === 'AdminGuard')) {
      return true;
    }
    return /(^|\/)admin(\/|$)/.test((req.originalUrl ?? req.url ?? '').split('?')[0] ?? '');
  }
}
