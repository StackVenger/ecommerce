import { canOpenAdminPage, firstAllowedAdminPage, hasFullAccess } from '../access';

const productsOnly = {
  role: 'ADMIN',
  staffPermissions: ['products:view', 'products:create', 'products:edit', 'products:delete'],
};

describe('admin page access', () => {
  it('gives Super Admin and Admin without a staff role everything', () => {
    expect(hasFullAccess({ role: 'SUPER_ADMIN', staffPermissions: ['products:view'] })).toBe(true);
    expect(hasFullAccess({ role: 'ADMIN', staffPermissions: null })).toBe(true);
    expect(canOpenAdminPage({ role: 'ADMIN' }, '/admin/settings/payment')).toBe(true);
  });

  it('opens only product pages for a products-only role', () => {
    for (const path of [
      '/admin/products',
      '/admin/products/new',
      '/admin/products/abc/edit',
      '/admin/categories',
      '/admin/brands',
      '/admin/questions',
    ]) {
      expect([path, canOpenAdminPage(productsOnly, path)]).toEqual([path, true]);
    }
    for (const path of [
      '/admin',
      '/admin/orders',
      '/admin/customers',
      '/admin/settings/shipping',
      '/admin/users',
      '/admin/roles',
      '/admin/audit-logs',
      '/admin/something-new',
    ]) {
      expect([path, canOpenAdminPage(productsOnly, path)]).toEqual([path, false]);
    }
  });

  it('needs products:create for Add Product', () => {
    const viewer = { role: 'ADMIN', staffPermissions: ['products:view'] };
    expect(canOpenAdminPage(viewer, '/admin/products')).toBe(true);
    expect(canOpenAdminPage(viewer, '/admin/products/new')).toBe(false);
  });

  it('sends a role without dashboard access to its first allowed page', () => {
    expect(firstAllowedAdminPage(productsOnly)).toBe('/admin/products');
    expect(firstAllowedAdminPage({ role: 'ADMIN', staffPermissions: [] })).toBeNull();
    expect(firstAllowedAdminPage({ role: 'SUPER_ADMIN' })).toBe('/admin');
  });

  it('opens the security pages only with the security permission', () => {
    const fraudTeam = { role: 'ADMIN', staffPermissions: ['security:view'] };
    expect(canOpenAdminPage(fraudTeam, '/admin/security/settings')).toBe(true);
    expect(firstAllowedAdminPage(fraudTeam)).toBe('/admin/security');
    expect(canOpenAdminPage(productsOnly, '/admin/security')).toBe(false);
  });
});
