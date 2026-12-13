import { Permission } from '../../admin/dto/role.dto';

/**
 * Which permission an admin request needs, from its route and HTTP method.
 * One table for the whole admin API, so a new admin endpoint is covered by
 * its resource name instead of needing its own decorator. Returns null for
 * requests a custom role does not limit (e.g. uploads).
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
  'shipping-methods': { view: Permission.SETTINGS_VIEW, edit: Permission.SETTINGS_EDIT },
  'email-templates': { view: Permission.SETTINGS_VIEW, edit: Permission.SETTINGS_EDIT },
  reviews: { view: Permission.REVIEWS_VIEW, edit: Permission.REVIEWS_MODERATE },
  pages: { view: Permission.PAGES_VIEW, edit: Permission.PAGES_EDIT },
  banners: { view: Permission.PAGES_VIEW, edit: Permission.BANNERS_EDIT },
  menus: { view: Permission.PAGES_VIEW, edit: Permission.MENUS_EDIT },
  coupons: { view: Permission.COUPONS_VIEW, edit: Permission.COUPONS_EDIT },
  dashboard: { view: Permission.REPORTS_VIEW, edit: Permission.REPORTS_VIEW },
  analytics: { view: Permission.REPORTS_VIEW, edit: Permission.REPORTS_VIEW },
  'audit-logs': { view: Permission.AUDIT_VIEW, edit: Permission.AUDIT_VIEW },
};

export function requiredPermission(method: string, path: string): Permission | null {
  const segments = (path.split('?')[0] ?? '')
    .split('/')
    .filter((s) => s && s !== 'api' && !/^v\d+$/.test(s));
  const resource = segments[0] === 'admin' ? segments[1] : segments[0];
  const rule = resource ? RULES[resource] : undefined;
  if (!rule) {
    return null;
  }
  const verb = method.toUpperCase();
  if (verb === 'GET' || verb === 'HEAD') {
    return rule.view;
  }
  if (resource === 'orders' && segments.includes('cancel')) {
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
