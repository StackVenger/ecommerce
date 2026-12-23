import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { requiredPermission } from '../../common/auth/permissions';
import { normalizeBlacklistValue } from '../blacklist.service';
import { UpdateSecuritySettingsDto } from '../dto/security-settings.dto';
import {
  addressHash,
  customerIp,
  newDeviceCookie,
  normalizeEmail,
  normalizeIp,
  productsHash,
  readDeviceCookie,
} from '../identity';
import { levelFor, RiskFacts, scoreRisk } from '../risk-score';
import { dayRange } from '../security-admin.service';
import { DEFAULT_SECURITY_CONFIG, describeChanges, withDefaults } from '../security-config';
import { TurnstileService } from '../turnstile.service';

const risk = DEFAULT_SECURITY_CONFIG.risk;
const quiet: RiskFacts = {
  phoneOrders: 1,
  ipOrders: 1,
  devicePhones: 1,
  deviceEmails: 1,
  duplicateAttempts: 0,
  refusedDeliveries: 0,
  addressCustomers: 1,
  captchaFailures: 0,
};

describe('risk score', () => {
  it('is 0 for a first order', () => {
    expect(scoreRisk(quiet, risk)).toEqual({ score: 0, level: 'LOW', reasons: [] });
  });

  it.each([
    ['phoneOrders', 2, 30],
    ['ipOrders', 3, 15],
    ['devicePhones', 2, 20],
    ['duplicateAttempts', 2, 20],
    ['refusedDeliveries', 1, 25],
    ['addressCustomers', 2, 15],
    ['captchaFailures', 1, 20],
  ] as const)('%s adds its default points', (rule, count, points) => {
    expect(scoreRisk({ ...quiet, [rule]: count }, risk).score).toBe(points);
  });

  it('uses the suggested levels', () => {
    const at = (n: number) => levelFor(n, risk.thresholds);
    expect([0, 29, 30, 49, 50, 79, 80, 100].map(at)).toEqual([
      'LOW',
      'LOW',
      'MEDIUM',
      'MEDIUM',
      'HIGH',
      'HIGH',
      'CRITICAL',
      'CRITICAL',
    ]);
  });

  it('follows edited points, switched-off rules and never passes 100', () => {
    const edited = withDefaults({
      risk: { rules: { phoneOrders: { points: 90 }, captchaFailures: { enabled: false } } },
    }).risk;
    const facts = { ...quiet, phoneOrders: 9, refusedDeliveries: 2, captchaFailures: 5 };
    const result = scoreRisk(facts, edited);
    expect(result.score).toBe(100);
    expect(result.reasons.map((r) => r.rule)).toEqual(['phoneOrders', 'refusedDeliveries']);
  });

  it('customers sharing only a network stay low risk', () => {
    expect(scoreRisk({ ...quiet, ipOrders: 50 }, risk).level).toBe('LOW');
  });
});

describe('identifiers', () => {
  it('reads IPv4, mapped IPv4 and groups an IPv6 /64', () => {
    expect(normalizeIp('::ffff:103.10.20.30')).toBe('103.10.20.30');
    expect(normalizeIp('2001:db8:1:2::1')).toBe('2001:db8:1:2::/64');
    expect(normalizeIp('2001:db8:1:2:ffff:1:2:3')).toBe('2001:db8:1:2::/64');
    expect(normalizeIp('2001:0db8:1:2::/64')).toBe('2001:db8:1:2::/64');
    expect(normalizeIp('300.1.1.1')).toBeNull();
    expect(normalizeIp('not an ip')).toBeNull();
  });

  it('does not treat our own network as a customer', () => {
    for (const ip of ['127.0.0.1', '::1', '172.18.0.1', '::ffff:10.0.0.4', '192.168.1.9', null]) {
      expect(customerIp(ip)).toBeNull();
    }
    expect(customerIp('103.10.20.30')).toBe('103.10.20.30');
  });

  it('sees through Gmail aliases but not other domains', () => {
    expect(normalizeEmail(' A.b.C+shop@Gmail.com ')).toBe('abc@gmail.com');
    expect(normalizeEmail('a.b+x@example.com')).toBe('a.b+x@example.com');
    expect(normalizeEmail('nobody')).toBeNull();
  });

  it('matches the same products in any order and the same address in any style', () => {
    const a = { productId: 'a' };
    const b = { productId: 'b', variantId: 'v1' };
    expect(productsHash([a, b])).toBe(productsHash([b, a]));
    expect(productsHash([a])).not.toBe(productsHash([a, b]));
    const home = { addressLine1: 'House 12, Road 5', area: 'Mirpur', district: 'Dhaka' };
    expect(addressHash(home)).toBe(addressHash({ ...home, addressLine1: 'house-12  road 5' }));
    expect(addressHash({ addressLine1: 'বাড়ি ১২, রোড ৫' })).not.toBeNull();
    expect(addressHash({ addressLine1: 'Mirpur' })).toBeNull();
  });

  it('accepts only device cookies it signed', () => {
    const { id, cookie } = newDeviceCookie('secret');
    expect(readDeviceCookie(`x=1; shop_device=${cookie}`, 'secret')).toBe(id);
    expect(readDeviceCookie(`shop_device=${cookie}`, 'other')).toBeNull();
    expect(readDeviceCookie(`shop_device=${id}.${'0'.repeat(32)}`, 'secret')).toBeNull();
    expect(readDeviceCookie(undefined, 'secret')).toBeNull();
  });

  it('normalises blacklist values', () => {
    expect(normalizeBlacklistValue('PHONE', '+880 1712-345678')).toBe('01712345678');
    expect(normalizeBlacklistValue('PHONE', '12345')).toBeNull();
    expect(normalizeBlacklistValue('IP', '103.10.20.30 ')).toBe('103.10.20.30');
    expect(normalizeBlacklistValue('DEVICE', 'abc')).toBeNull();
  });
});

describe('settings', () => {
  const check = async (body: object) =>
    (
      await validate(plainToInstance(UpdateSecuritySettingsDto, body), {
        whitelist: true,
        forbidNonWhitelisted: true,
      })
    ).length;

  it('has the requested default limits', () => {
    expect(
      DEFAULT_SECURITY_CONFIG.rateLimits.map((r) => [r.subject, r.maxOrders, r.windowMinutes]),
    ).toEqual([
      ['phone', 2, 5],
      ['phone', 5, 60],
      ['ip', 5, 10],
      ['device', 5, 10],
      ['email', 3, 10],
    ]);
  });

  it('accepts its own defaults and refuses broken values', async () => {
    expect(await check(DEFAULT_SECURITY_CONFIG)).toBe(0);
    const [first] = DEFAULT_SECURITY_CONFIG.rateLimits;
    expect(await check({ rateLimits: [{ ...first, maxOrders: 0 }] })).toBeGreaterThan(0);
    expect(await check({ risk: { ...risk, rules: {} } })).toBeGreaterThan(0);
    expect(await check({ unknown: true })).toBeGreaterThan(0);
  });

  it('lists what changed, for the log', () => {
    const after = withDefaults({ risk: { thresholds: { high: 60 } } });
    expect(describeChanges(DEFAULT_SECURITY_CONFIG, after)).toEqual([
      'risk.thresholds.high: 50 → 60',
    ]);
  });

  it('is open only to roles with the security permissions', () => {
    expect(requiredPermission('GET', '/api/v1/admin/security/settings')).toBe('security:view');
    expect(requiredPermission('PUT', '/api/v1/admin/security/settings')).toBe('security:edit');
    expect(requiredPermission('DELETE', '/api/v1/admin/security/blacklist/:id')).toBe(
      'security:edit',
    );
  });

  it('reads filter days as Bangladesh days', () => {
    const { start, end } = dayRange({ from: '2026-12-01', to: '2026-12-02' });
    expect(start.toISOString()).toBe('2026-11-30T18:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-02T18:00:00.000Z');
  });
});

describe('Turnstile', () => {
  const answer = (body: unknown) =>
    jest.spyOn(global, 'fetch').mockResolvedValue({ json: async () => body } as Response);
  afterEach(() => jest.restoreAllMocks());
  const service = new TurnstileService();

  it('passes and fails tokens as Cloudflare says', async () => {
    answer({ success: true });
    await expect(service.verify('t', 's')).resolves.toBe('passed');
    answer({ success: false, 'error-codes': ['timeout-or-duplicate'] });
    await expect(service.verify('t', 's')).resolves.toBe('failed');
  });

  it('does not blame the customer for an outage or a wrong secret', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('network'));
    await expect(service.verify('t', 's')).resolves.toBe('unavailable');
    answer({ success: false, 'error-codes': ['invalid-input-secret'] });
    await expect(service.verify('t', 's')).resolves.toBe('unavailable');
    await expect(service.isSecretValid('s')).resolves.toBe(false);
  });
});
