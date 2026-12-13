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

import { requiredPermission } from './permissions';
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
    const path = req.originalUrl ?? req.url ?? req.route?.path ?? '';
    const needed = requiredPermission(req.method, path);
    if (needed && !permissions.includes(needed)) {
      throw new ForbiddenException(`Your role does not allow this (needs "${needed}").`);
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
