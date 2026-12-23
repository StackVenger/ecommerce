import { Permission } from '../../admin/dto/role.dto';

/**
 * Which permission an admin request needs, from its route and HTTP method.
 * One table for the whole admin API, so a new admin endpoint is covered by
 * its resource name instead of needing its own decorator.
 *
 * Pass the matched route template (req.route.path), not the raw URL. An
 * admin route whose resource is not in the table returns DENY: a custom
 * role never gets access by default.
 */
interface Rule {
  view: Permission;
  create?: Permission;
  edit: Permission;
  remove?: Permission;
}

const catalogue: Rule = {
  view: Permission.PRODUCTS_VIEW,
  create: Permission.PRODUCTS_CREATE,
  edit: Permission.PRODUCTS_EDIT,
  remove: Permission.PRODUCTS_DELETE,
};

const RULES: Record<string, Rule> = {
  products: catalogue,
  categories: catalogue,
  brands: catalogue,
  'product-questions': { view: Permission.PRODUCTS_VIEW, edit: Permission.PRODUCTS_EDIT },
  orders: { view: Permission.ORDERS_VIEW, edit: Permission.ORDERS_EDIT },
  payment: { view: Permission.ORDERS_VIEW, edit: Permission.ORDERS_EDIT },
  users: {
    view: Permission.USERS_VIEW,
    create: Permission.USERS_CREATE,
    edit: Permission.USERS_EDIT,
    remove: Permission.USERS_DELETE,
  },
  newsletter: { view: Permission.USERS_VIEW, edit: Permission.USERS_EDIT },
  roles: { view: Permission.USERS_VIEW, edit: Permission.USERS_EDIT },
  settings: { view: Permission.SETTINGS_VIEW, edit: Permission.SETTINGS_EDIT },
  theme: { view: Permission.SETTINGS_VIEW, edit: Permission.SETTINGS_EDIT },
  couriers: { view: Permission.SETTINGS_VIEW, edit: Permission.SETTINGS_EDIT },
  'shipping-methods': { view: Permission.SETTINGS_VIEW, edit: Permission.SETTINGS_EDIT },
  'email-templates': { view: Permission.SETTINGS_VIEW, edit: Permission.SETTINGS_EDIT },
  reviews: { view: Permission.REVIEWS_VIEW, edit: Permission.REVIEWS_MODERATE },
  pages: { view: Permission.PAGES_VIEW, edit: Permission.PAGES_EDIT },
  banners: { view: Permission.PAGES_VIEW, edit: Permission.BANNERS_EDIT },
  // Client review photos are banner-like content.
  'client-reviews': { view: Permission.PAGES_VIEW, edit: Permission.BANNERS_EDIT },
  menus: { view: Permission.PAGES_VIEW, edit: Permission.MENUS_EDIT },
  coupons: { view: Permission.COUPONS_VIEW, edit: Permission.COUPONS_EDIT },
  dashboard: { view: Permission.REPORTS_VIEW, edit: Permission.REPORTS_VIEW },
  analytics: { view: Permission.REPORTS_VIEW, edit: Permission.REPORTS_VIEW },
  security: { view: Permission.SECURITY_VIEW, edit: Permission.SECURITY_EDIT },
  'audit-logs': { view: Permission.AUDIT_VIEW, edit: Permission.AUDIT_VIEW },
};

export const DENY = 'deny';
export const ALLOW = 'allow';

/** Uploading images is part of editing products or content. */
const UPLOAD_PERMISSIONS = [
  Permission.PRODUCTS_CREATE,
  Permission.PRODUCTS_EDIT,
  Permission.BANNERS_EDIT,
  Permission.PAGES_EDIT,
];

export function requiredPermission(
  method: string,
  routePath: string,
): Permission | Permission[] | typeof DENY | typeof ALLOW {
  const segments = (routePath.split('?')[0] ?? '')
    .toLowerCase()
    .split('/')
    .filter((s) => s && s !== 'api' && !/^v\d+$/.test(s));
  const resource = segments[0] === 'admin' ? segments[1] : segments[0];
  if (resource === 'upload') {
    return UPLOAD_PERMISSIONS;
  }
  // Everyone on staff reads their own notifications (they are already
  // filtered by permission when created).
  if (resource === 'notifications') {
    return ALLOW;
  }
  const rule = resource ? RULES[resource] : undefined;
  if (!rule) {
    return DENY;
  }
  const verb = method.toUpperCase();
  if (verb === 'GET' || verb === 'HEAD') {
    return rule.view;
  }
  // Cancelling orders and refunding money need the stronger permission.
  if (
    (resource === 'orders' && segments.includes('cancel')) ||
    (resource === 'payment' && segments.includes('refund'))
  ) {
    return Permission.ORDERS_CANCEL;
  }
  if (verb === 'POST') {
    return rule.create ?? rule.edit;
  }
  if (verb === 'DELETE') {
    return rule.remove ?? rule.edit;
  }
  return rule.edit;
}
