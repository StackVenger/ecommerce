import { staffWriteMeta } from '../audit.interceptor';

/** Only 2 audit entries existed after dozens of admin writes (ADM-AUD-01). */
describe('staffWriteMeta: which requests are audit-logged without @AuditLog', () => {
  const admin = { role: 'ADMIN' };

  it('records admin writes and names the entity from the route', () => {
    expect(
      staffWriteMeta({ method: 'PATCH', user: admin, route: { path: '/admin/orders/:id/status' } }),
    ).toEqual({ entity: 'Order' });
    expect(staffWriteMeta({ method: 'POST', user: admin, route: { path: '/coupons' } })).toEqual({
      entity: 'Coupon',
    });
    expect(
      staffWriteMeta({ method: 'DELETE', user: admin, route: { path: '/admin/categories/:id' } }),
    ).toEqual({ entity: 'Category' });
    expect(
      staffWriteMeta({
        method: 'PATCH',
        user: { role: 'SUPER_ADMIN' },
        originalUrl: '/api/v1/admin/product-questions/q1?x=1',
      }),
    ).toEqual({ entity: 'ProductQuestion' });
  });

  it('ignores reads, customers and staff shopping or account actions', () => {
    expect(staffWriteMeta({ method: 'GET', user: admin, route: { path: '/admin/orders' } })).toBe(
      undefined,
    );
    expect(
      staffWriteMeta({ method: 'POST', user: { role: 'CUSTOMER' }, route: { path: '/orders' } }),
    ).toBe(undefined);
    expect(staffWriteMeta({ method: 'POST', route: { path: '/orders' } })).toBe(undefined);
    expect(staffWriteMeta({ method: 'POST', user: admin, route: { path: '/cart/items' } })).toBe(
      undefined,
    );
    expect(staffWriteMeta({ method: 'POST', user: admin, route: { path: '/auth/logout' } })).toBe(
      undefined,
    );
  });

  it('still records admin routes whose name looks personal', () => {
    expect(
      staffWriteMeta({ method: 'PATCH', user: admin, route: { path: '/admin/users/:id' } }),
    ).toEqual({ entity: 'User' });
  });
});
