/**
 * Order security against a real API, Postgres and Redis, over HTTP.
 *
 * Uses its own empty database and never touches another one:
 *   createdb ecommerce_security_test
 *   SECURITY_E2E_DATABASE_URL=postgresql://…/ecommerce_security_test \
 *     pnpm exec jest --config test/jest-e2e.json security
 * Skipped when that variable is not set.
 */
import { randomUUID } from 'crypto';

import { ValidationPipe, VersioningType } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

const url = process.env.SECURITY_E2E_DATABASE_URL;
if (url && !/_test(\?|$)/.test(url)) {
  throw new Error('SECURITY_E2E_DATABASE_URL must point to a database whose name ends in _test');
}
process.env.DATABASE_URL = url ?? process.env.DATABASE_URL;
process.env.REDIS_URL = process.env.SECURITY_E2E_REDIS_URL ?? 'redis://localhost:6379/9';
process.env.CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = '1';

/* eslint-disable @typescript-eslint/no-explicit-any */
(url ? describe : describe.skip)('Order security (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: any;
  let redis: any;
  let base: string;
  let adminToken: string;
  let productIds: string[];
  // Random starts, so a second run on the same database meets new customers.
  let nextPhone = 10_000_000 + Math.floor(Math.random() * 80_000_000);
  const network = `103.${Math.floor(Math.random() * 250) + 1}`;
  let nextIp = 1;

  const phone = () => `017${(nextPhone += 7)}`;
  const ip = () => `${network}.${Math.floor(nextIp / 250)}.${(nextIp++ % 250) + 1}`;

  const home = (street: string) => `${street}, ${randomUUID()}`;

  const call = async (method: string, path: string, body?: unknown, headers = {}) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json: any = await res.json().catch(() => ({}));
    const cookie = res.headers.get('set-cookie')?.split(';')[0];
    return { status: res.status, body: json, cookie };
  };
  const admin = (method: string, path: string, body?: unknown) =>
    call(method, `/admin/security${path}`, body, { authorization: `Bearer ${adminToken}` });

  interface Buyer {
    deliveryPhone?: string;
    phone?: string;
    ip?: string;
    email?: string;
    cookie?: string;
    address?: string;
    product?: number;
    session?: string;
    key?: string;
    captcha?: string;
    token?: string;
  }

  const fillCart = async (b: Buyer, session: string) => {
    const res = await call(
      'POST',
      '/cart/items',
      { productId: productIds[b.product ?? 0], quantity: 1 },
      { 'x-session-id': session, ...(b.token ? { authorization: `Bearer ${b.token}` } : {}) },
    );
    expect(res.status).toBe(201);
  };

  /** Fresh cart, then POST /orders, as a browser (or a script) would. */
  const order = async (b: Buyer = {}) => {
    const session = b.session ?? `sess-${randomUUID()}`;
    if (!b.session) {
      await fillCart(b, session);
    }
    const number = b.phone ?? phone();
    return call(
      'POST',
      '/orders',
      {
        paymentMethod: 'COD',
        ...(b.token
          ? {}
          : { guestFullName: 'Test Buyer', guestPhone: number, guestEmail: b.email }),
        shippingFullName: 'Test Buyer',
        shippingPhone: b.deliveryPhone ?? number,
        shippingAddressLine1: b.address ?? `House ${randomUUID()}, Road 5`,
        shippingDivision: 'Dhaka',
        shippingDistrict: 'Dhaka',
        shippingArea: 'Mirpur',
        shippingPostalCode: '1216',
      },
      {
        'x-session-id': session,
        'x-forwarded-for': b.ip ?? ip(),
        ...(b.cookie ? { cookie: b.cookie } : {}),
        ...(b.key ? { 'idempotency-key': b.key } : {}),
        ...(b.captcha ? { 'x-captcha-token': b.captcha } : {}),
        ...(b.token ? { authorization: `Bearer ${b.token}` } : {}),
      },
    );
  };
  const statuses = (all: Array<{ status: number }>) => all.map((r) => r.status);
  const saved = (res: { body: any }) =>
    prisma.orderSecurityAssessment.findUnique({ where: { orderId: res.body.data.id } });

  const makeUser = async (role: string, staffRoleId?: string) => {
    const user = await prisma.user.create({
      data: {
        email: `${randomUUID()}@example.com`,
        firstName: 'Test',
        lastName: role,
        role,
        staffRoleId,
        refreshToken: 'x',
      },
    });
    const token = app
      .get(JwtService, { strict: false })
      .sign({ sub: user.id, email: user.email, role }, { secret: process.env.JWT_SECRET });
    return { user, token };
  };

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const { PrismaService } = await import('../src/prisma/prisma.service');
    const { SecurityRedisService } = await import('../src/security/security-redis.service');
    const { ClientThrottlerGuard } = await import('../src/common/http/client-throttler.guard');
    // The flood guard would count this file's hundreds of requests as one visitor.
    jest.spyOn(ClientThrottlerGuard.prototype as any, 'shouldSkip').mockResolvedValue(true);

    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestExpressApplication>({ logger: ['error'] });
    app.set('trust proxy', 1);
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.listen(0);
    base = `${await app.getUrl()}/api/v1`.replace('[::1]', 'localhost');
    prisma = app.get(PrismaService);
    redis = app.get(SecurityRedisService, { strict: false });

    const category = await prisma.category.create({
      data: { name: 'Watches', slug: `w-${randomUUID()}` },
    });
    productIds = [];
    for (let i = 0; i < 6; i++) {
      const p = await prisma.product.create({
        data: {
          name: `Watch ${i}`,
          slug: randomUUID(),
          sku: randomUUID(),
          description: 'Test',
          price: 1000 + i,
          quantity: 1000,
          status: 'ACTIVE',
          categoryId: category.id,
        },
      });
      productIds.push(p.id);
    }
    adminToken = (await makeUser('SUPER_ADMIN')).token;
  });

  beforeEach(async () => {
    await redis.run((c: any) => c.flushdb());
    await prisma.securitySettings.deleteMany();
    await prisma.securityBlacklistEntry.deleteMany();
  });

  afterAll(async () => {
    await redis?.run((c: any) => c.flushdb());
    await app?.close();
  });

  // ─── Limits ────────────────────────────────────────────────────────────────

  it('limits orders from one phone, however it is written, and logs it', async () => {
    const p = phone();
    const all = [
      await order({ phone: p, product: 0 }),
      await order({ phone: `+88${p}`, product: 1 }),
      await order({ phone: `${p.slice(0, 5)}-${p.slice(5)}`, product: 2 }),
    ];
    expect(statuses(all)).toEqual([201, 201, 429]);
    expect(all[2].body.errorCode).toBe('ORDER_LIMIT');
    const event = await prisma.securityEvent.findFirst({ where: { type: 'RATE_LIMIT', phone: p } });
    expect(event).toMatchObject({ blocked: true });
    expect(await prisma.order.count({ where: { guestPhone: p } })).toBe(2);
  });

  it('limits orders from one IP, even with new phones and no cookies', async () => {
    const from = ip();
    const all = [];
    for (let i = 0; i < 6; i++) {
      all.push(await order({ ip: from, product: i }));
    }
    expect(statuses(all)).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it('cannot be fooled by a forged X-Forwarded-For', async () => {
    const from = ip();
    const all = [];
    for (let i = 0; i < 6; i++) {
      all.push(await order({ ip: `8.8.8.${i}, ${from}`, product: i }));
    }
    expect(all[5].status).toBe(429);
  });

  it('limits one device and one email account', async () => {
    const { cookie } = await call('GET', '/checkout/security');
    const device = [];
    for (let i = 0; i < 6; i++) {
      device.push(await order({ cookie, product: i }));
    }
    // Several phones on one device also raises the risk, but does not refuse on its own.
    expect(statuses(device)).toEqual([201, 201, 201, 201, 201, 429]);

    const email = [];
    for (const e of ['ab.c@gmail.com', 'abc@gmail.com', 'abc+1@gmail.com', 'ABC@gmail.com']) {
      email.push(await order({ email: e, product: email.length }));
    }
    expect(statuses(email)).toEqual([201, 201, 201, 429]);
  });

  it('holds when orders arrive at the same moment', async () => {
    const p = phone();
    const sessions = Array.from({ length: 8 }, () => `sess-${randomUUID()}`);
    await Promise.all(sessions.map((s, i) => fillCart({ product: i % 6 }, s)));
    const all = await Promise.all(sessions.map((session) => order({ session, phone: p })));
    expect(statuses(all).filter((s) => s === 201)).toHaveLength(2);
    expect(statuses(all).filter((s) => s === 429)).toHaveLength(6);
  });

  it('a failed order does not use up the limit', async () => {
    const p = phone();
    const empty = `sess-${randomUUID()}`;
    expect((await order({ session: empty, phone: p })).status).toBe(400);
    expect(statuses([await order({ phone: p }), await order({ phone: p, product: 1 })])).toEqual([
      201, 201,
    ]);
  });

  it('applies to signed-in customers too', async () => {
    const { token } = await makeUser('CUSTOMER');
    const p = phone();
    const all = [];
    for (let i = 0; i < 3; i++) {
      all.push(await order({ token, phone: p, product: i }));
    }
    expect(statuses(all)).toEqual([201, 201, 429]);
  });

  it('still limits when Redis is down, by counting saved orders', async () => {
    const spy = jest.spyOn(redis, 'run').mockResolvedValue(null);
    try {
      const p = phone();
      const all = [];
      for (let i = 0; i < 3; i++) {
        all.push(await order({ phone: p, product: i }));
      }
      expect(statuses(all)).toEqual([201, 201, 429]);
    } finally {
      spy.mockRestore();
    }
  });

  it('uses changed settings for the very next order, and records the change', async () => {
    const p = phone();
    expect((await order({ phone: p })).status).toBe(201);
    const { body } = await admin('GET', '/settings');
    const rateLimits = body.data.config.rateLimits.map((r: any) =>
      r.id === 'phone-short' ? { ...r, maxOrders: 1 } : r,
    );
    expect((await admin('PUT', '/settings', { rateLimits })).status).toBe(200);
    expect((await order({ phone: p, product: 1 })).status).toBe(429);

    rateLimits[0].maxOrders = 4;
    await admin('PUT', '/settings', { rateLimits });
    expect((await order({ phone: p, product: 1 })).status).toBe(201);
    const change = await prisma.securityEvent.findFirst({
      where: { type: 'SETTINGS_CHANGE' },
      orderBy: { createdAt: 'desc' },
    });
    expect(change.reason).toContain('rateLimits.phone-short.maxOrders: 1 → 4');
    expect(change.actorName).toBe('Test SUPER_ADMIN');
  });

  // ─── Duplicates and idempotency ────────────────────────────────────────────

  it('flags an identical order for review, and refuses it when set to block', async () => {
    const buyer = { phone: phone(), address: home('House 9, Road 77, Block C') };
    await order(buyer);
    const second = await order(buyer);
    expect(second.status).toBe(201);
    expect(await saved(second)).toMatchObject({ reviewStatus: 'PENDING', score: 50 });

    const { duplicates } = (await admin('GET', '/settings')).body.data.config;
    await admin('PUT', '/settings', { duplicates: { ...duplicates, action: 'BLOCK' } });
    const other = { phone: phone(), address: home('House 10, Road 78, Block D') };
    const first = await order(other);
    expect(first.status).toBe(201);
    const refused = await order(other);
    expect(refused).toMatchObject({ status: 409, body: { errorCode: 'DUPLICATE_ORDER' } });

    // Once the first is cancelled, ordering again is fine.
    await prisma.order.update({
      where: { id: first.body.data.id },
      data: { status: 'CANCELLED' },
    });
    expect((await order(other)).status).toBe(201);
  });

  it('lets only one of several simultaneous identical orders through when blocking', async () => {
    const { duplicates } = (await admin('GET', '/settings')).body.data.config;
    await admin('PUT', '/settings', { duplicates: { ...duplicates, action: 'BLOCK' } });
    const p = phone();
    const sessions = Array.from({ length: 5 }, () => `sess-${randomUUID()}`);
    await Promise.all(sessions.map((s) => fillCart({}, s)));
    await Promise.all(sessions.map((session) => order({ session, phone: p })));
    expect(await prisma.order.count({ where: { guestPhone: p } })).toBe(1);
  });

  it('warns the customer when set to allow', async () => {
    const { duplicates } = (await admin('GET', '/settings')).body.data.config;
    await admin('PUT', '/settings', { duplicates: { ...duplicates, action: 'ALLOW' } });
    const buyer = { phone: phone(), address: home('House 11, Road 79, Block E') };
    expect((await order(buyer)).body.data.warning).toBeUndefined();
    expect((await order(buyer)).body.data.warning).toContain('looks the same');
  });

  it('creates one order for repeated requests with the same key, at once or later', async () => {
    const session = `sess-${randomUUID()}`;
    await fillCart({}, session);
    const p = phone();
    const send = () => order({ session, phone: p, key: `key-${session}` });
    const all = await Promise.all([send(), send(), send()]);
    all.push(await send());
    expect(statuses(all)).toEqual([201, 201, 201, 201]);
    expect(new Set(all.map((r) => r.body.data.orderNumber)).size).toBe(1);
    expect(await prisma.order.count({ where: { guestPhone: p } })).toBe(1);
  });

  it('creates one order from one cart without a key', async () => {
    const session = `sess-${randomUUID()}`;
    await fillCart({}, session);
    const p = phone();
    await Promise.all([1, 2, 3].map(() => order({ session, phone: p })));
    expect(await prisma.order.count({ where: { guestPhone: p } })).toBe(1);
  });

  // ─── Risk ──────────────────────────────────────────────────────────────────

  it('notices many phones and email accounts on one device', async () => {
    const { risk } = (await admin('GET', '/settings')).body.data.config;
    risk.rules.deviceEmails.enabled = true;
    await admin('PUT', '/settings', { risk });
    const { cookie } = await call('GET', '/checkout/security');
    await order({ cookie, email: 'one@example.com' });
    const row = await saved(await order({ cookie, email: 'two@example.com', product: 1 }));
    expect(row.reasons.map((r: any) => r.rule)).toEqual(['devicePhones', 'deviceEmails']);
    expect(row.score).toBe(35);

    const { body } = await admin('GET', '/devices');
    const device = body.data.items.find((d: any) => d.deviceId === row.deviceId);
    expect(device).toMatchObject({ orders: 2, emails: ['one@example.com', 'two@example.com'] });
    expect(device.phones).toHaveLength(2);
  });

  it('leaves customers who share a network, a device or an address alone', async () => {
    const from = ip();
    const family = home('Flat 4B, Shapla Tower, Road 3');
    const { cookie } = await call('GET', '/checkout/security');
    const rows = [
      await order({ ip: from }),
      await order({ ip: from, product: 1 }),
      await order({ ip: from, cookie, product: 2, address: family }),
      await order({ ip: ip(), cookie, product: 3 }),
      await order({ ip: from, product: 4, address: family }),
    ];
    expect(rows.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    for (const res of rows.slice(0, 4)) {
      expect(await saved(res)).toMatchObject({ level: 'LOW', reviewStatus: 'NOT_REQUIRED' });
    }
    // Same network and same address together is worth a look, but never refused.
    expect(await saved(rows[4])).toMatchObject({ level: 'MEDIUM', reviewStatus: 'PENDING' });
    // A trusted network (office, campus) has no IP limit.
    const office = ip();
    await admin('PUT', '/settings', { trustedIps: [office] });
    for (let i = 0; i < 7; i++) {
      expect((await order({ ip: office, product: i % 6 })).status).toBe(201);
    }
  });

  it('refuses a critical score and restricts the device, not the phone or IP', async () => {
    const p = phone();
    const from = ip();
    const first = await order({ phone: p, ip: from });
    await prisma.order.update({ where: { id: first.body.data.id }, data: { status: 'RETURNED' } });
    const { risk } = (await admin('GET', '/settings')).body.data.config;
    risk.thresholds.critical = 55;
    await admin('PUT', '/settings', { risk });

    // Same phone (+30), refused delivery (+25).
    const refused = await order({ phone: p, ip: from, product: 1 });
    expect(refused).toMatchObject({ status: 403, body: { errorCode: 'ORDER_RESTRICTED' } });
    expect(JSON.stringify(refused.body)).not.toMatch(/risk|score/i);
    const entries = await prisma.securityBlacklistEntry.findMany();
    expect(entries.map((e: any) => e.type)).toEqual(['DEVICE']);
    expect(entries.every((e: any) => e.automatic && e.expiresAt > new Date())).toBe(true);
    expect((await order({ ip: from, product: 2 })).status).toBe(201);
  });

  it('refuses phone numbers it cannot check', async () => {
    const p = phone();
    await admin('POST', '/blacklist', { type: 'PHONE', value: p, reason: 'Fake orders' });
    for (const shippingPhone of [`${p}x9`, `${p}0`, 'call me']) {
      const res = await order({ deliveryPhone: shippingPhone });
      expect([shippingPhone, res.status]).toEqual([shippingPhone, 400]);
    }
  });

  it('ignores or refuses risk decisions sent by the browser', async () => {
    const session = `sess-${randomUUID()}`;
    await fillCart({}, session);
    const res = await call(
      'POST',
      '/orders',
      { paymentMethod: 'COD', riskScore: 0, captchaPassed: true },
      { 'x-session-id': session },
    );
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('riskScore should not exist');
  });

  // ─── Blacklist ─────────────────────────────────────────────────────────────

  it('blocks phones, IPs and devices until they are removed or expire', async () => {
    const p = phone();
    const from = ip();
    const { cookie } = await call('GET', '/checkout/security');
    const deviceId = (cookie as string).split('=')[1].split('.')[0];
    const add = (type: string, value: string, expiresAt?: string) =>
      admin('POST', '/blacklist', { type, value, reason: 'Fake orders', expiresAt });

    const entry = await add('PHONE', `+880${p.slice(1)}`);
    expect(entry).toMatchObject({ status: 201, body: { data: { value: p, expiresAt: null } } });
    expect((await add('PHONE', p)).status).toBe(409);
    await add('IP', from);
    await add('DEVICE', deviceId, new Date(Date.now() + 60_000).toISOString());

    expect((await order({ phone: p })).status).toBe(403);
    expect((await order({ ip: from })).status).toBe(403);
    expect((await order({ cookie })).status).toBe(403);
    expect((await order()).status).toBe(201);

    expect((await admin('DELETE', `/blacklist/${entry.body.data.id}`)).status).toBe(200);
    expect((await order({ phone: p })).status).toBe(201);
    await prisma.securityBlacklistEntry.updateMany({
      where: { type: 'DEVICE' },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await order({ cookie })).status).toBe(201);

    const history = (await admin('GET', '/blacklist/history')).body.data.items;
    expect(history.filter((h: any) => h.value === p).map((h: any) => h.action)).toEqual([
      'REMOVED',
      'ADDED',
    ]);
  });

  // ─── CAPTCHA ───────────────────────────────────────────────────────────────

  describe('CAPTCHA', () => {
    const { fetch: realFetch } = global;
    const turnOn = async () => {
      const { captcha } = (await admin('GET', '/settings')).body.data.config;
      return admin('PUT', '/settings', {
        captcha: { ...captcha, enabled: true, siteKey: 'site-key' },
        turnstileSecret: 'very-secret-key',
      });
    };
    beforeEach(() => {
      global.fetch = (async (input: any, init: any) => {
        if (!String(input).includes('challenges.cloudflare.com')) {
          return realFetch(input, init);
        }
        const token = new URLSearchParams(init.body).get('response');
        return new Response(JSON.stringify({ success: token === 'good', 'error-codes': [] }));
      }) as typeof fetch;
    });
    afterEach(() => {
      global.fetch = realFetch;
    });

    it('is needed for a suspicious order, checked by the server and never shows the secret', async () => {
      const on = await turnOn();
      expect(on.status).toBe(200);
      expect(JSON.stringify(on.body)).not.toContain('very-secret-key');
      const row = await prisma.securitySettings.findUnique({ where: { id: 'default' } });
      expect(row.turnstileSecret).not.toContain('very-secret-key');
      expect(JSON.stringify(row.config)).not.toContain('very-secret-key');
      const site = await call('GET', '/checkout/security');
      expect(site.body).toEqual({ data: { siteKey: 'site-key' } });

      const p = phone();
      expect((await order({ phone: p })).status).toBe(201);
      const asked = await order({ phone: p, product: 1 });
      expect(asked).toMatchObject({ status: 403, body: { errorCode: 'CAPTCHA_REQUIRED' } });
      const failed = await order({ phone: p, product: 1, captcha: 'bad' });
      expect(failed).toMatchObject({ status: 403, body: { errorCode: 'CAPTCHA_FAILED' } });
      const passed = await order({ phone: p, product: 1, captcha: 'good' });
      expect(passed.status).toBe(201);
      // +30 same phone, +20 failed CAPTCHA.
      expect(await saved(passed)).toMatchObject({ captchaPassed: true, score: 50 });
    });

    it('is needed after repeated failed submissions', async () => {
      await turnOn();
      const { cookie } = await call('GET', '/checkout/security');
      for (let i = 0; i < 3; i++) {
        const session = `sess-${randomUUID()}`;
        await fillCart({}, session);
        await order({ session, cookie, phone: '123' });
      }
      const asked = await order({ cookie });
      expect(asked).toMatchObject({ status: 403, body: { errorCode: 'CAPTCHA_REQUIRED' } });
      expect((await order({ cookie, captcha: 'good' })).status).toBe(201);
    });

    it('cannot be turned on without keys', async () => {
      const { captcha } = (await admin('GET', '/settings')).body.data.config;
      const res = await admin('PUT', '/settings', { captcha: { ...captcha, enabled: true } });
      expect(res.status).toBe(400);
    });
  });

  // ─── Admin ─────────────────────────────────────────────────────────────────

  it('shows the dashboard, filters and review, to staff with the permission only', async () => {
    const buyer = { phone: phone(), address: home('House 20, Road 90, Block F') };
    await order(buyer);
    const flagged = await order(buyer);
    const { orderNumber, id } = flagged.body.data;

    const { body } = await admin('GET', `/orders?order=${orderNumber}&level=HIGH`);
    expect(body.data.items).toHaveLength(1);
    expect(body.data.items[0]).not.toHaveProperty('idempotencyKey');
    expect((await admin('GET', `/orders?phone=${buyer.phone}`)).body.data.items).toHaveLength(2);
    const overview = (await admin('GET', `/overview?phone=${buyer.phone}`)).body.data;
    expect(overview.stats).toMatchObject({ suspiciousOrders: 1, awaitingReview: 1 });
    expect(overview.trend).toHaveLength(30);

    const reviewed = await admin('PATCH', `/orders/${id}/review`, { decision: 'APPROVED' });
    expect(reviewed.body.data).toMatchObject({ reviewStatus: 'APPROVED' });

    const as = (token: string, method: string, path: string, data?: unknown) =>
      call(method, `/admin/security${path}`, data, { authorization: `Bearer ${token}` });
    expect((await call('GET', '/admin/security/settings')).status).toBe(401);
    expect((await as((await makeUser('CUSTOMER')).token, 'GET', '/settings')).status).toBe(403);
    const viewer = await prisma.staffRole.create({
      data: { name: randomUUID(), permissions: ['security:view'] },
    });
    const { token } = await makeUser('ADMIN', viewer.id);
    expect((await as(token, 'GET', '/settings')).status).toBe(200);
    expect((await as(token, 'PUT', '/settings', { trustedIps: [] })).status).toBe(403);
  });

  it('keeps price, stock and quantity decisions on the server', async () => {
    const session = `sess-${randomUUID()}`;
    await fillCart({ product: 5 }, session);
    await prisma.product.update({ where: { id: productIds[5] }, data: { quantity: 0 } });
    expect((await order({ session })).status).toBe(400);
    await prisma.product.update({
      where: { id: productIds[5] },
      data: { quantity: 1000, status: 'ACTIVE' },
    });
    const res = await order({ session });
    expect(Number(res.body.data.subtotal)).toBe(1005);
    const bad = await call(
      'POST',
      '/cart/items',
      { productId: productIds[0], quantity: -3 },
      { 'x-session-id': session },
    );
    expect(bad.status).toBe(400);
  });
});
