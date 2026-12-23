import { randomBytes } from 'crypto';

import { DENY, requiredPermission } from '../../common/auth/permissions';
import { decryptSecret, encryptSecret } from '../../common/crypto/secret-box';
import { CourierConfigService } from '../courier-config.service';
import { CourierHistoryService, pickOrderPhone } from '../courier-history.service';
import { CourierLookupScheduler } from '../courier-lookup.processor';
import { CourierApiError, EMPTY_STATS } from '../courier-types';

const KEY = randomBytes(32).toString('base64');
const PHONE = '01700000000';

/** A tiny in-memory stand-in for the tables involved. */
function setup(orderPhones: Record<string, string> = { o1: PHONE }) {
  const configs: any[] = [];
  const histories: any[] = [];
  const logs: any[] = [];
  const blankHistory = { ...EMPTY_STATS, lookupError: null, lastCheckedAt: null };
  const prisma: any = {
    courierConfiguration: {
      findMany: async () => configs,
      findUnique: async ({ where }: any) =>
        configs.find((c) => c.courier === where.courier) ?? null,
      update: async ({ where, data }: any) =>
        Object.assign(
          configs.find((c) => c.courier === where.courier),
          data,
        ),
      upsert: async ({ where, update, create }: any) => {
        const row = configs.find((c) => c.courier === where.courier);
        if (row) {
          return Object.assign(row, update);
        }
        configs.push({
          connectionStatus: 'NOT_TESTED',
          isEnabled: false,
          cacheHours: 24,
          ...create,
        });
        return configs.at(-1);
      },
    },
    customerCourierHistory: {
      findMany: async () => histories,
      findUnique: async ({ where }: any) => {
        const k = where.customerPhone_courier;
        const row = histories.find(
          (h) => h.customerPhone === k.customerPhone && h.courier === k.courier,
        );
        return row ? { ...row } : null;
      },
      upsert: async ({ where, update, create }: any) => {
        const k = where.customerPhone_courier;
        const row = histories.find(
          (h) => h.customerPhone === k.customerPhone && h.courier === k.courier,
        );
        if (row) {
          return Object.assign(row, update);
        }
        histories.push({ ...blankHistory, ...create });
        return histories.at(-1);
      },
    },
    courierLookupLog: {
      create: async ({ data }: any) => logs.push(data),
      findFirst: async () => null,
      groupBy: async () => [{ courier: 'PATHAO', _count: { _all: logs.length } }],
    },
    order: {
      findUnique: async ({ where }: any) =>
        orderPhones[where.id]
          ? { guestPhone: null, user: null, shippingAddress: { phone: orderPhones[where.id] } }
          : null,
    },
  };
  const provider = (courier: string) => ({
    courier,
    testConnection: jest.fn().mockResolvedValue(undefined),
    lookup: jest.fn().mockResolvedValue({
      hasHistory: true,
      stats: {
        ...EMPTY_STATS,
        successRate: 90,
        deliveredParcels: 9,
        returnedParcels: 1,
        totalParcels: 10,
      },
    }),
  });
  const pathao = provider('PATHAO');
  const steadfast = provider('STEADFAST');
  const env = { get: (k: string) => (k === 'CREDENTIALS_ENCRYPTION_KEY' ? KEY : undefined) };
  const config = new CourierConfigService(prisma, env as any, pathao as any, steadfast as any);
  const history = new CourierHistoryService(prisma, config);
  const enableBoth = async () => {
    await config.update('PATHAO', {
      clientId: 'client-id-1234',
      clientSecret: 'TOPSECRET',
      isEnabled: true,
    });
    await config.update('STEADFAST', {
      apiKey: 'api-key-abcd99',
      secretKey: 'HIDDENKEY',
      isEnabled: true,
    });
  };
  const expire = () =>
    histories.forEach((h) => (h.lastCheckedAt = new Date(Date.now() - 25 * 60 * 60_000)));
  return { config, history, pathao, steadfast, configs, histories, logs, enableBoth, expire };
}

describe('courier keys', () => {
  it('are encrypted in the database and masked in every reply', async () => {
    const t = setup();
    await t.enableBoth();
    const stored = JSON.stringify(t.configs);
    const shown = JSON.stringify(await t.config.list());
    for (const text of [stored, shown]) {
      expect(text).not.toMatch(/TOPSECRET|HIDDENKEY|client-id-1234|api-key-abcd99/);
    }
    expect(shown).toContain('••••••••1234');
    expect(shown).not.toContain(t.configs[0].credentials);
  });

  it('cannot be read with another key, moved to another courier or altered', () => {
    const key = randomBytes(32);
    const sealed = encryptSecret('hello', key, 'PATHAO');
    expect(decryptSecret(sealed, key, 'PATHAO')).toBe('hello');
    expect(() => decryptSecret(sealed, randomBytes(32), 'PATHAO')).toThrow();
    expect(() => decryptSecret(sealed, key, 'STEADFAST')).toThrow();
  });

  it('a blank field keeps the saved key', async () => {
    const t = setup();
    await t.enableBoth();
    await t.config.update('PATHAO', { clientId: 'client-id-9999', clientSecret: '' });
    expect(t.pathao.testConnection).toHaveBeenLastCalledWith(
      { clientId: 'client-id-9999', clientSecret: 'TOPSECRET' },
      expect.anything(),
    );
  });

  it('are tested on save, and a bad pair is reported', async () => {
    const t = setup();
    t.pathao.testConnection.mockRejectedValue(new CourierApiError('AUTH', 'Pathao rejected it.'));
    const view = await t.config.update('PATHAO', { clientId: 'x', clientSecret: 'y' });
    expect(view).toMatchObject({
      connectionStatus: 'FAILED',
      connectionMessage: 'Pathao rejected it.',
    });
  });

  it('are needed before a courier can be turned on', async () => {
    const t = setup();
    await expect(t.config.update('PATHAO', { isEnabled: true })).rejects.toThrow(
      /Save the API keys/,
    );
    await expect(t.config.update('PATHAO', { clientId: 'x' })).rejects.toThrow(/both keys/);
  });

  it('are only sent to a new site when both are typed again', async () => {
    const t = setup();
    await t.enableBoth();
    t.steadfast.testConnection.mockClear();
    const baseUrl = 'https://api.steadfast.example/v2/';
    await expect(t.config.update('STEADFAST', { baseUrl })).rejects.toThrow(/both keys again/);
    await expect(
      t.config.update('STEADFAST', { baseUrl, apiKey: 'only-one-typed' }),
    ).rejects.toThrow(/both keys again/);
    expect(t.steadfast.testConnection).not.toHaveBeenCalled();

    const keys = { apiKey: 'api-key-abcd99', secretKey: 'HIDDENKEY' };
    const view = await t.config.update('STEADFAST', { baseUrl, ...keys });
    expect(view.baseUrls[0]?.value).toBe('https://api.steadfast.example/v2');
    expect(t.steadfast.testConnection.mock.calls[0]?.[1]).toMatchObject({
      baseUrl: 'https://api.steadfast.example/v2',
    });
  });

  it('are tested again after a new path on the same site, and back on the default', async () => {
    const t = setup();
    await t.enableBoth();
    t.steadfast.testConnection.mockClear();
    await t.config.update('STEADFAST', { baseUrl: 'https://portal.packzy.com/api/v2' });
    expect(t.steadfast.testConnection).toHaveBeenCalledTimes(1);
    const view = await t.config.update('STEADFAST', { baseUrl: '' });
    expect(view.baseUrls[0]?.value).toBe('https://portal.packzy.com/api/v1');
    expect(t.steadfast.testConnection).toHaveBeenCalledTimes(2);
    await t.config.update('STEADFAST', { baseUrl: 'https://portal.packzy.com/api/v1' });
    expect(t.steadfast.testConnection).toHaveBeenCalledTimes(2);
  });

  it('need the settings permission; order lookups need the orders permission', () => {
    expect(requiredPermission('GET', '/api/v1/admin/couriers')).toBe('settings:view');
    expect(requiredPermission('PUT', '/api/v1/admin/couriers/:courier')).toBe('settings:edit');
    expect(requiredPermission('GET', '/api/v1/admin/orders/:id/courier-history')).toBe(
      'orders:view',
    );
    expect(requiredPermission('POST', '/api/v1/admin/orders/:id/courier-history/refresh')).toBe(
      'orders:edit',
    );
    expect(requiredPermission('GET', '/api/v1/admin/unknown')).toBe(DENY);
  });
});

describe('customer lookups', () => {
  it('asks each courier once per customer, then reuses the result for their other orders', async () => {
    const t = setup({ o1: PHONE, o2: '+8801700000000' });
    await t.enableBoth();
    await t.history.checkForOrder('o1');
    const second = await t.history.checkForOrder('o2');
    expect(second.map((o) => o.result)).toEqual(['recent', 'recent']);
    expect(t.pathao.lookup).toHaveBeenCalledTimes(1);
    expect(t.pathao.lookup.mock.calls[0][0]).toBe(PHONE);
    expect(t.histories).toHaveLength(2);
  });

  it('looks again once the saved result is older than the cache time', async () => {
    const t = setup();
    await t.enableBoth();
    await t.history.checkForOrder('o1');
    t.expire();
    await t.history.checkForOrder('o1');
    expect(t.pathao.lookup).toHaveBeenCalledTimes(2);
  });

  it('shares one call between requests made at the same moment', async () => {
    const t = setup();
    await t.enableBoth();
    await Promise.all([
      t.history.refreshForOrder('o1'),
      t.history.refreshForOrder('o1'),
      t.history.checkForOrder('o1'),
    ]);
    expect(t.pathao.lookup).toHaveBeenCalledTimes(1);
    expect(t.logs).toHaveLength(2);
  });

  it('manual refresh ignores the 24 h cache, but not a result from seconds ago', async () => {
    const t = setup();
    await t.enableBoth();
    await t.history.refreshForOrder('o1');
    expect((await t.history.refreshForOrder('o1')).outcomes[0]?.result).toBe('recent');
    t.histories.forEach((h) => (h.lastCheckedAt = new Date(Date.now() - 2 * 60_000)));
    expect((await t.history.refreshForOrder('o1')).outcomes[0]?.result).toBe('updated');
  });

  it('one courier failing does not stop the other, and shows as unavailable, not 0%', async () => {
    const t = setup();
    await t.enableBoth();
    t.steadfast.lookup.mockRejectedValue(new CourierApiError('TIMEOUT', 'Too slow.'));
    const { outcomes, overview } = await t.history.refreshForOrder('o1');
    expect(outcomes.map((o) => o.result)).toEqual(['updated', 'failed']);
    expect(overview.couriers[1]).toMatchObject({
      status: 'unavailable',
      successRate: null,
      error: 'Too slow.',
    });
    expect(overview.overall).toMatchObject({ rate: 90, basis: 'single' });
  });

  it('failed or repeated empty answers never erase good figures', async () => {
    const t = setup();
    await t.enableBoth();
    await t.history.checkForOrder('o1');
    t.pathao.lookup.mockRejectedValue(new CourierApiError('UNAVAILABLE', 'Down.'));
    t.steadfast.lookup.mockResolvedValue({ hasHistory: false, stats: EMPTY_STATS });
    for (let i = 0; i < 2; i++) {
      t.expire();
      await t.history.refreshForOrder('o1');
    }
    const { couriers } = await t.history.overviewForOrder('o1');
    expect(couriers.map((c) => [c.status, c.successRate])).toEqual([
      ['ok', 90],
      ['ok', 90],
    ]);
    expect(couriers[0]?.error).toBe('Down.');
  });

  it('a customer the courier does not know is "no history"', async () => {
    const t = setup();
    await t.enableBoth();
    t.pathao.lookup.mockResolvedValue({ hasHistory: false, stats: EMPTY_STATS });
    const { overview } = await t.history.refreshForOrder('o1');
    expect(overview.couriers[0]).toMatchObject({ status: 'no_history', successRate: null });
  });

  it('shows merchant reports even without parcels, next to earlier figures too', async () => {
    const t = setup();
    await t.enableBoth();
    await t.history.checkForOrder('o1');
    const stats = { ...EMPTY_STATS, fraudReports: 2, fraudCategories: { refused: 2 } };
    t.steadfast.lookup.mockResolvedValue({ hasHistory: false, stats });
    t.expire();
    const known = await t.history.refreshForOrder('o1');
    expect(known.overview.couriers[1]).toMatchObject({
      status: 'ok',
      successRate: 90,
      fraudReports: 2,
      fraudCategories: { refused: 2 },
    });

    const fresh = setup();
    await fresh.enableBoth();
    fresh.steadfast.lookup.mockResolvedValue({ hasHistory: false, stats });
    const { overview } = await fresh.history.refreshForOrder('o1');
    expect(overview.couriers[1]).toMatchObject({ status: 'no_history', fraudReports: 2 });
  });

  it('stops calling after rejected keys or a reached limit', async () => {
    const t = setup();
    await t.enableBoth();
    t.pathao.lookup.mockRejectedValue(new CourierApiError('AUTH', 'Rejected.'));
    t.steadfast.lookup.mockRejectedValue(new CourierApiError('RATE_LIMITED', 'Limit.'));
    await t.history.refreshForOrder('o1');
    const { outcomes } = await t.history.refreshForOrder('o1');
    expect(outcomes.map((o) => o.result)).toEqual(['failed', 'failed']);
    expect(t.pathao.lookup).toHaveBeenCalledTimes(1);
    expect(t.steadfast.lookup).toHaveBeenCalledTimes(1);
  });

  it('never calls a courier for a bad number or when it is off', async () => {
    const bad = setup({ o1: '12345' });
    await bad.enableBoth();
    expect((await bad.history.refreshForOrder('o1')).outcomes[0]?.message).toMatch(/no valid/);
    expect(bad.pathao.lookup).not.toHaveBeenCalled();

    const off = setup();
    await off.enableBoth();
    await off.config.update('PATHAO', { isEnabled: false });
    const { outcomes } = await off.history.refreshForOrder('o1');
    expect(outcomes.map((o) => o.result)).toEqual(['off', 'updated']);
    // Connected but switched off is told apart from never connected.
    const { couriers } = await off.history.overviewForOrder('o1');
    expect(couriers[0]).toMatchObject({ status: 'off', hasKeys: true });
    const none = await setup().history.overviewForOrder('o1');
    expect(none.couriers[0]).toMatchObject({ status: 'off', hasKeys: false });
  });

  it('counts customers for the dashboard', async () => {
    const t = setup({ o1: PHONE, o2: '01800000000' });
    await t.enableBoth();
    await t.history.checkForOrder('o1');
    t.pathao.lookup.mockRejectedValue(new CourierApiError('TIMEOUT', 'Slow.'));
    t.steadfast.lookup.mockRejectedValue(new CourierApiError('TIMEOUT', 'Slow.'));
    await t.history.checkForOrder('o2');
    expect(await t.history.summary()).toMatchObject({
      customersChecked: 2,
      high: 1,
      unavailable: 1,
    });
  });
});

describe('orders', () => {
  it('use the delivery phone, then the guest or account phone', () => {
    expect(pickOrderPhone({ shippingAddress: { phone: PHONE }, guestPhone: '01800000000' })).toBe(
      PHONE,
    );
    expect(pickOrderPhone({ shippingAddress: { phone: 'bad' }, guestPhone: '01800000000' })).toBe(
      '01800000000',
    );
  });

  it('a queue problem never reaches the checkout', async () => {
    const scheduler = new CourierLookupScheduler({
      add: jest.fn().mockRejectedValue(new Error('redis down')),
    } as any);
    await expect(scheduler.onOrderPlaced({ orderId: 'o1' } as any)).resolves.toBeUndefined();
  });
});
