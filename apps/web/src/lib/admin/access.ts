/**
 * Which admin pages a signed-in admin may open, from their staff role's
 * permissions. Mirrors the API's rules (apps/api common/auth/permissions.ts),
 * which enforce the same permissions on every request; this only decides
 * what the admin menu shows and which pages open.
 */
interface AccessUser {
  role?: string;
  staffPermissions?: string[] | null;
}

/** Page prefix → the permission needed to open it (most specific first). */
const PAGE_RULES: Array<{ prefix: string; exact?: boolean; permission: string }> = [
  { prefix: '/admin/products/new', permission: 'products:create' },
  { prefix: '/admin/products', permission: 'products:view' },
  { prefix: '/admin/categories', permission: 'products:view' },
  { prefix: '/admin/brands', permission: 'products:view' },
  { prefix: '/admin/questions', permission: 'products:view' },
  { prefix: '/admin/orders/new', permission: 'orders:edit' },
  { prefix: '/admin/orders', permission: 'orders:view' },
  { prefix: '/admin/customers', permission: 'users:view' },
  { prefix: '/admin/users', permission: 'users:view' },
  { prefix: '/admin/roles', permission: 'users:view' },
  { prefix: '/admin/reviews', permission: 'reviews:view' },
  { prefix: '/admin/pages', permission: 'pages:view' },
  { prefix: '/admin/banners', permission: 'pages:view' },
  { prefix: '/admin/client-reviews', permission: 'pages:view' },
  { prefix: '/admin/menus', permission: 'pages:view' },
  { prefix: '/admin/coupons', permission: 'coupons:view' },
  { prefix: '/admin/settings', permission: 'settings:view' },
  { prefix: '/admin/appearance', permission: 'settings:view' },
  { prefix: '/admin/email-templates', permission: 'settings:view' },
  { prefix: '/admin/security', permission: 'security:view' },
  { prefix: '/admin/audit-logs', permission: 'audit:view' },
  { prefix: '/admin/analytics', permission: 'reports:view' },
  { prefix: '/admin', exact: true, permission: 'reports:view' },
];

/** Full access: Super Admin, or an Admin without a custom staff role. */
export function hasFullAccess(user: AccessUser | null | undefined): boolean {
  return !!user && (user.role === 'SUPER_ADMIN' || !user.staffPermissions);
}

export function hasPermission(user: AccessUser | null | undefined, permission: string): boolean {
  return hasFullAccess(user) || !!user?.staffPermissions?.includes(permission);
}

/** May this admin open this admin page? Unknown pages are closed to custom roles. */
export function canOpenAdminPage(user: AccessUser | null | undefined, path: string): boolean {
  if (!user) {
    return false;
  }
  if (hasFullAccess(user)) {
    return true;
  }
  const clean = path.split('?')[0]!.replace(/\/+$/, '') || '/admin';
  const rule = PAGE_RULES.find((r) =>
    r.exact ? clean === r.prefix : clean === r.prefix || clean.startsWith(`${r.prefix}/`),
  );
  return rule ? hasPermission(user, rule.permission) : false;
}

/** Where to send an admin who can't open the dashboard: their first allowed page. */
export function firstAllowedAdminPage(user: AccessUser | null | undefined): string | null {
  const order = [
    '/admin',
    '/admin/products',
    '/admin/orders',
    '/admin/customers',
    '/admin/reviews',
    '/admin/banners',
    '/admin/coupons',
    '/admin/settings',
    '/admin/users',
    '/admin/security',
    '/admin/audit-logs',
    '/admin/analytics',
  ];
  return order.find((p) => canOpenAdminPage(user, p)) ?? null;
}
