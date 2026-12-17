import { accountActions, deleteAccountDescription } from '../account-actions';

const admin = { id: 'a1', role: 'ADMIN' };
const superAdmin = { id: 's1', role: 'SUPER_ADMIN' };

describe('accountActions', () => {
  it('admins delete only accounts without orders', () => {
    expect(accountActions({ id: 'c1', role: 'CUSTOMER', orderCount: 0 }, admin).canDelete).toBe(
      true,
    );
    const withOrders = accountActions({ id: 'c1', role: 'CUSTOMER', orderCount: 2 }, admin);
    expect(withOrders.canDelete).toBe(false);
    expect(withOrders.canToggle).toBe(true);
    expect(withOrders.deleteBlocked).toMatch(/2 orders/);
  });

  it('super admins delete anyone but themselves', () => {
    expect(
      accountActions({ id: 'c1', role: 'CUSTOMER', orderCount: 9 }, superAdmin).canDelete,
    ).toBe(true);
    expect(
      accountActions({ id: 's2', role: 'SUPER_ADMIN', orderCount: 0 }, superAdmin).canDelete,
    ).toBe(true);
    const self = accountActions({ id: 's1', role: 'SUPER_ADMIN', orderCount: 0 }, superAdmin);
    expect(self).toMatchObject({ isSelf: true, canDelete: false, canToggle: false });
  });

  it('admins cannot touch super admins', () => {
    const r = accountActions({ id: 's2', role: 'SUPER_ADMIN', orderCount: 0 }, admin);
    expect(r).toMatchObject({ canDelete: false, canToggle: false });
  });

  it('says orders are kept', () => {
    expect(deleteAccountDescription(3)).toMatch(/3 orders stay in Orders/);
    expect(deleteAccountDescription(0)).not.toMatch(/orders stay/);
  });
});
