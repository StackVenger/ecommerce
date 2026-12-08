import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { ROLES_KEY } from '../decorators/roles.decorator';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

/** True for routes mounted under an `admin` path segment, e.g. /api/v1/admin/users. */
export function isAdminPath(request: {
  route?: { path?: string };
  originalUrl?: string;
  url?: string;
}): boolean {
  const path = request.route?.path ?? request.originalUrl ?? request.url ?? '';
  return /(^|\/)admin(\/|$)/.test(path.split('?')[0] ?? '');
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // Get the required roles from the @Roles() decorator
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // Get the user from the request (set by JwtAuthGuard)
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    // No @Roles() on the route: allow, except on admin routes. An admin route
    // that forgot its @Roles() must fail closed rather than open to customers.
    if (!requiredRoles || requiredRoles.length === 0) {
      if (!isAdminPath(request)) {
        return true;
      }
      if (!user || !ADMIN_ROLES.includes(user.role)) {
        throw new ForbiddenException('Access denied - admin privileges required');
      }
      return true;
    }

    if (!user) {
      throw new ForbiddenException('Access denied - no user context');
    }

    // Check if the user has one of the required roles
    const hasRole = requiredRoles.some((role) => user.role === role);

    if (!hasRole) {
      throw new ForbiddenException(
        `Access denied - requires one of the following roles: ${requiredRoles.join(', ')}`,
      );
    }

    return true;
  }
}
