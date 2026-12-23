import { randomUUID } from 'crypto';

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { LimitSubject, MAX_WINDOW_MINUTES, RateLimitRule, SecurityConfig } from './security-config';
import { SecurityRedisService } from './security-redis.service';
import { PrismaService } from '../prisma/prisma.service';

/** Everything that identifies one order attempt. */
export interface AttemptIdentity {
  /** Delivery phone first, then the contact phone when it differs. */
  phones: string[];
  email: string | null;
  ip: string | null;
  deviceId: string | null;
  productsHash: string;
  addressHash: string | null;
}

export interface LimitHit {
  rule: RateLimitRule;
  retryAfterSeconds: number;
}

export interface Reservation {
  id: string;
  /** Limits that are full. With `denied`, one of them refuses the order. */
  hits: LimitHit[];
  denied: boolean;
  /** Reservations of earlier, still standing orders that look the same. */
  duplicates: string[];
  release: () => Promise<void>;
}

const KEEP_MS = MAX_WINDOW_MINUTES * 60_000;
/** A reservation without a saved order is an order still being placed, for this long. */
const IN_FLIGHT_MS = 120_000;

/**
 * Checks every limit and adds this order to every window in one step, so
 * orders sent at the same moment cannot all see "one place left".
 * KEYS: windows to join, then one cooldown key per check.
 * Windows are sorted sets of reservation ids scored by time; counting is done
 * with the window set by the admin right now, so changes apply at once.
 */
const RESERVE = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local member, keep, p = ARGV[1], tonumber(ARGV[2]), cjson.decode(ARGV[3])
local hits, denied = {}, 0
for i, c in ipairs(p.checks) do
  local set, cd, retry = KEYS[c.set], KEYS[c.cd], nil
  local since = '(' .. (now - c.window)
  local started = tonumber(redis.call('GET', cd) or 0)
  if now < started + c.cooldown then
    retry = started + c.cooldown - now
  elseif redis.call('ZCOUNT', set, since, '+inf') >= c.max then
    if c.cooldown > 0 then
      redis.call('SET', cd, now, 'PX', keep)
      retry = c.cooldown
    else
      local place = redis.call('ZREVRANGE', set, c.max - 1, c.max - 1, 'WITHSCORES')
      retry = tonumber(place[2]) + c.window - now
    end
  end
  if retry then
    hits[#hits + 1] = i .. ':' .. math.ceil(retry / 1000)
    if c.block then denied = 1 end
  end
end
local same = {}
if denied == 0 then
  for _, i in ipairs(p.dups) do
    for _, m in ipairs(redis.call('ZRANGEBYSCORE', KEYS[i], '(' .. (now - p.dupWindow), '+inf')) do
      same[#same + 1] = m
    end
  end
  for _, i in ipairs(p.join) do
    redis.call('ZREMRANGEBYSCORE', KEYS[i], '-inf', now - keep)
    redis.call('ZADD', KEYS[i], now, member)
    redis.call('PEXPIRE', KEYS[i], keep)
  end
end
return { denied, table.concat(hits, ','), table.concat(same, ',') }
`;

const COUNT_FAILURE = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return n
`;

@Injectable()
export class OrderLimitsService {
  constructor(
    private readonly redis: SecurityRedisService,
    private readonly prisma: PrismaService,
  ) {}

  async reserve(who: AttemptIdentity, config: SecurityConfig): Promise<Reservation> {
    const id = `${Date.now()}-${randomUUID()}`;
    const checks = this.checks(who, config);
    const dupSets = this.duplicateSets(who, config);

    const keys: string[] = [];
    const key = (name: string): number => {
      const at = keys.indexOf(name);
      return at >= 0 ? at + 1 : keys.push(name);
    };
    const join = [...this.identitySets(who), ...dupSets].map(key);
    const plan = {
      checks: checks.map(({ rule, value }) => ({
        set: key(windowKey(rule.subject, value)),
        // A changed limit starts without the old limit's cooldown.
        cd: key(`sec:cool:${rule.id}:${rule.maxOrders}:${rule.windowMinutes}:${value}`),
        max: rule.maxOrders,
        window: rule.windowMinutes * 60_000,
        cooldown: rule.cooldownMinutes * 60_000,
        block: rule.action === 'BLOCK',
      })),
      dups: dupSets.map(key),
      dupWindow: config.duplicates.windowMinutes * 60_000,
      join,
    };
    const answer = await this.redis.run(
      (client) =>
        client.eval(RESERVE, keys.length, ...keys, id, KEEP_MS, JSON.stringify(plan)) as Promise<
          [number, string, string]
        >,
    );
    if (!answer) {
      return this.reserveFromDatabase(id, who, config, checks);
    }
    const [denied, hits, same] = answer.value;
    const joined = join.map((i) => keys[i - 1] as string);
    return {
      id,
      denied: denied === 1,
      hits: hits
        .split(',')
        .filter(Boolean)
        .map((hit) => {
          const [index, seconds] = hit.split(':').map(Number) as [number, number];
          return {
            rule: (checks[index - 1] as { rule: RateLimitRule }).rule,
            retryAfterSeconds: Math.max(1, seconds),
          };
        }),
      duplicates: await this.standing([...new Set(same.split(',').filter(Boolean))]),
      release: async () => {
        await this.redis.run((client) => Promise.all(joined.map((k) => client.zrem(k, id))));
      },
    };
  }

  /** Counts a refused or failed checkout, per device and per IP. */
  async noteFailure(
    who: { deviceId?: string | null; ip?: string | null },
    minutes: number,
  ): Promise<void> {
    const keys = failureKeys(who);
    await this.redis.run((client) =>
      Promise.all(keys.map((k) => client.eval(COUNT_FAILURE, 1, k, minutes * 60_000))),
    );
  }

  async failures(who: { deviceId?: string | null; ip?: string | null }) {
    const read = async (key: string | undefined) => {
      const answer = key ? await this.redis.run((client) => client.get(key)) : null;
      return Number(answer?.value ?? 0);
    };
    const [device, ip] = await Promise.all([
      read(who.deviceId ? `sec:fail:device:${who.deviceId}` : undefined),
      read(who.ip ? `sec:fail:ip:${who.ip}` : undefined),
    ]);
    return { device, ip };
  }

  async clearFailures(deviceId: string | null): Promise<void> {
    if (deviceId) {
      await this.redis.run((client) => client.del(`sec:fail:device:${deviceId}`));
    }
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  private checks(who: AttemptIdentity, config: SecurityConfig) {
    const values: Record<LimitSubject, string[]> = {
      phone: who.phones,
      email: who.email ? [who.email] : [],
      device: who.deviceId ? [who.deviceId] : [],
      // Many customers can share a trusted network: no IP limit there.
      ip: who.ip && !config.trustedIps.includes(who.ip) ? [who.ip] : [],
    };
    return config.rateLimits
      .filter((rule) => rule.enabled)
      .flatMap((rule) => values[rule.subject].map((value) => ({ rule, value })));
  }

  private identitySets(who: AttemptIdentity): string[] {
    return [
      ...who.phones.map((p) => windowKey('phone', p)),
      ...(who.email ? [windowKey('email', who.email)] : []),
      ...(who.deviceId ? [windowKey('device', who.deviceId)] : []),
      ...(who.ip ? [windowKey('ip', who.ip)] : []),
    ];
  }

  private duplicateSets(who: AttemptIdentity, config: SecurityConfig): string[] {
    const d = config.duplicates;
    if (!d.enabled) {
      return [];
    }
    const what = d.matchProducts ? who.productsHash : 'any';
    return [
      ...(d.matchPhone ? who.phones.map((p) => `phone:${p}`) : []),
      ...(d.matchEmail && who.email ? [`email:${who.email}`] : []),
      ...(d.matchAddress && who.addressHash ? [`address:${who.addressHash}`] : []),
    ].map((identity) => `sec:same:${what}:${identity}`);
  }

  /** Leaves out cancelled orders, and attempts that never became an order. */
  private async standing(ids: string[]): Promise<string[]> {
    if (ids.length === 0) {
      return [];
    }
    const saved = await this.prisma.orderSecurityAssessment.findMany({
      where: { reservationId: { in: ids } },
      select: { reservationId: true, order: { select: { status: true } } },
    });
    const status = new Map(saved.map((row) => [row.reservationId, row.order.status]));
    return ids.filter((id) =>
      status.has(id)
        ? status.get(id) !== 'CANCELLED'
        : Date.now() - Number(id.split('-')[0]) < IN_FLIGHT_MS,
    );
  }

  /** Redis is down: count saved orders instead. No cooldowns, but the limits still hold. */
  private async reserveFromDatabase(
    id: string,
    who: AttemptIdentity,
    config: SecurityConfig,
    checks: Array<{ rule: RateLimitRule; value: string }>,
  ): Promise<Reservation> {
    const hits: LimitHit[] = [];
    for (const { rule, value } of checks) {
      const windowMs = rule.windowMinutes * 60_000;
      const count = await this.prisma.orderSecurityAssessment.count({
        where: { ...subjectWhere(rule.subject, value), createdAt: { gt: ago(windowMs) } },
      });
      if (count >= rule.maxOrders) {
        hits.push({ rule, retryAfterSeconds: Math.ceil(windowMs / 1000) });
      }
    }
    const d = config.duplicates;
    const same: Prisma.OrderSecurityAssessmentWhereInput[] = [
      ...(d.matchPhone ? who.phones.map((p) => subjectWhere('phone', p)) : []),
      ...(d.matchEmail && who.email ? [{ email: who.email }] : []),
      ...(d.matchAddress && who.addressHash ? [{ addressHash: who.addressHash }] : []),
    ];
    const duplicates =
      d.enabled && same.length > 0
        ? await this.prisma.orderSecurityAssessment.findMany({
            where: {
              OR: same,
              ...(d.matchProducts ? { productsHash: who.productsHash } : {}),
              createdAt: { gt: ago(d.windowMinutes * 60_000) },
              order: { status: { not: 'CANCELLED' } },
            },
            select: { reservationId: true },
          })
        : [];
    return {
      id,
      hits,
      denied: hits.some((h) => h.rule.action === 'BLOCK'),
      duplicates: duplicates.map((row) => row.reservationId),
      release: async () => undefined,
    };
  }
}

export const ago = (ms: number): Date => new Date(Date.now() - ms);

const windowKey = (subject: LimitSubject, value: string): string =>
  `sec:orders:${subject}:${value}`;

const failureKeys = (who: { deviceId?: string | null; ip?: string | null }): string[] => [
  ...(who.deviceId ? [`sec:fail:device:${who.deviceId}`] : []),
  ...(who.ip ? [`sec:fail:ip:${who.ip}`] : []),
];

export function subjectWhere(
  subject: LimitSubject,
  value: string,
): Prisma.OrderSecurityAssessmentWhereInput {
  switch (subject) {
    case 'phone':
      return { OR: [{ phone: value }, { contactPhone: value }] };
    case 'email':
      return { email: value };
    case 'device':
      return { deviceId: value };
    case 'ip':
      return { ipAddress: value };
  }
}
