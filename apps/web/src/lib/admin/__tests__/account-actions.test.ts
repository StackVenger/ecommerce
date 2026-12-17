import { accountActions } from '../account-actions';

const admin = { id: 'a1', role: 'ADMIN' };
const superAdmin = { id: 's1', role: 'SUPER_ADMIN' };

describe('accountActions', () => {
  it('admins deactivate but never delete', () => {
    const r = accountActions({ id: 'c1', role: 'CUSTOMER', orderCount: 0 }, admin);
    expect(r).toMatchObject({ canToggle: true, canDelete: false });
    expect(r.deleteBlocked).toMatch(/Only a super admin/);
  });

  it('super admins delete accounts without orders, other super admins too', () => {
    expect(
      accountActions({ id: 'c1', role: 'CUSTOMER', orderCount: 0 }, superAdmin).canDelete,
    ).toBe(true);
    expect(
      accountActions({ id: 's2', role: 'SUPER_ADMIN', orderCount: 0 }, superAdmin).canDelete,
    ).toBe(true);
  });

  it('admins deactivate customers only; super admins anyone but themselves', () => {
    expect(accountActions({ id: 'c1', role: 'CUSTOMER', orderCount: 0 }, admin).canToggle).toBe(
      true,
    );
    expect(accountActions({ id: 'a2', role: 'ADMIN', orderCount: 0 }, admin).canToggle).toBe(false);
    expect(accountActions({ id: 'v1', role: 'VENDOR', orderCount: 0 }, admin).canToggle).toBe(
      false,
    );
    expect(accountActions({ id: 'a2', role: 'ADMIN', orderCount: 0 }, superAdmin).canToggle).toBe(
      true,
    );
  });

  it('nobody deletes an account with orders', () => {
    const r = accountActions({ id: 'c1', role: 'CUSTOMER', orderCount: 3 }, superAdmin);
    expect(r).toMatchObject({ canDelete: false, canToggle: true });
    expect(r.deleteBlocked).toMatch(/3 orders, so it can’t be deleted/);
  });

  it('nobody deletes or deactivates themselves; admins cannot touch super admins', () => {
    expect(
      accountActions({ id: 's1', role: 'SUPER_ADMIN', orderCount: 0 }, superAdmin),
    ).toMatchObject({
      isSelf: true,
      canDelete: false,
      canToggle: false,
    });
    expect(accountActions({ id: 's2', role: 'SUPER_ADMIN', orderCount: 0 }, admin)).toMatchObject({
      canDelete: false,
      canToggle: false,
    });
  });
});
