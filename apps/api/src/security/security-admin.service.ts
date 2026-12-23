import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SecurityEventType, SecurityReviewStatus, SecurityRiskLevel } from '@prisma/client';

import { PageQueryDto, ReviewOrderDto, SecurityQueryDto } from './dto/security-admin.dto';
import { normalizeIp } from './identity';
import { Actor, SecurityEventsService } from './security-events.service';
import { normalizeBdPhone } from '../common/bd-phone';
import { PrismaService } from '../prisma/prisma.service';

/** Things customers did, as opposed to changes made by staff. */
const FRAUD_EVENTS: SecurityEventType[] = [
  'RATE_LIMIT',
  'DUPLICATE_ORDER',
  'CAPTCHA_FAILED',
  'SUSPICIOUS_ORDER',
  'TEMPORARY_RESTRICTION',
  'BLACKLIST_BLOCK',
];
const DAY_MS = 24 * 60 * 60_000;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;

/** The Bangladesh date (UTC+6, no daylight saving) of a moment. */
const dhakaDay = (at: Date): string =>
  new Date(at.getTime() + 6 * 60 * 60_000).toISOString().slice(0, 10);

/** Start and end of the chosen Bangladesh days; the last 30 days by default. */
export function dayRange(query: { from?: string; to?: string }) {
  const parse = (day: string | undefined) => {
    const at = day ? new Date(`${day}T00:00:00+06:00`) : null;
    return at && !Number.isNaN(at.getTime()) ? at : null;
  };
  const lastDay = parse(query.to) ?? (parse(dhakaDay(new Date())) as Date);
  const end = new Date(lastDay.getTime() + DAY_MS);
  const wanted = parse(query.from) ?? new Date(end.getTime() - DEFAULT_DAYS * DAY_MS);
  const start = new Date(Math.max(wanted.getTime(), end.getTime() - MAX_DAYS * DAY_MS));
  return { start: start < end ? start : lastDay, end };
}

const paged = <T>(items: T[], total: number, { page, limit }: PageQueryDto) => ({
  items,
  pagination: { total, page, limit, pages: Math.ceil(total / limit) },
});

@Injectable()
export class SecurityAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventsService,
  ) {}

  // ─── Dashboard ─────────────────────────────────────────────────────────────

  async overview(query: SecurityQueryDto) {
    const orders = this.orderWhere(query);
    const events: Prisma.SecurityEventWhereInput = {
      AND: [this.eventWhere(query), { type: { in: FRAUD_EVENTS } }],
    };
    const count = (where: Prisma.OrderSecurityAssessmentWhereInput) =>
      this.prisma.orderSecurityAssessment.count({ where: { AND: [orders, where] } });
    const countEvents = (where: Prisma.SecurityEventWhereInput) =>
      this.prisma.securityEvent.count({ where: { AND: [events, where] } });
    const top = async (field: 'ipAddress' | 'phone') => {
      const rows = await this.prisma.securityEvent.groupBy({
        by: [field],
        where: { AND: [events, { [field]: { not: null } }] },
        _count: { _all: true },
        _max: { createdAt: true },
        orderBy: { _count: { id: 'desc' } },
        take: 5,
      });
      return rows.map((r) => ({
        value: r[field] as string,
        count: r._count._all,
        lastAt: r._max.createdAt,
      }));
    };

    const [suspicious, blocked, inReview, riskyOrders, riskyRefused, repeated, ips, phones, trend] =
      await Promise.all([
        count({ OR: [{ level: { not: 'LOW' } }, { reviewStatus: { not: 'NOT_REQUIRED' } }] }),
        countEvents({ blocked: true }),
        count({ reviewStatus: 'PENDING' }),
        count({ level: { in: ['HIGH', 'CRITICAL'] } }),
        countEvents({ type: 'TEMPORARY_RESTRICTION' }),
        countEvents({ type: { in: ['RATE_LIMIT', 'DUPLICATE_ORDER'] } }),
        top('ipAddress'),
        top('phone'),
        this.trend(query, events),
      ]);
    return {
      stats: {
        suspiciousOrders: suspicious,
        blockedOrders: blocked,
        awaitingReview: inReview,
        highRiskOrders: riskyOrders + riskyRefused,
        repeatedAttempts: repeated,
      },
      topIps: ips,
      topPhones: phones,
      trend,
    };
  }

  /** One row per day, quiet days included. */
  private async trend(query: SecurityQueryDto, where: Prisma.SecurityEventWhereInput) {
    const { start, end } = dayRange(query);
    const days = new Map<string, { day: string; blocked: number; flagged: number }>();
    for (let at = start.getTime(); at < end.getTime(); at += DAY_MS) {
      const day = dhakaDay(new Date(at));
      days.set(day, { day, blocked: 0, flagged: 0 });
    }
    // Newest first, so a flood of events can only cut off the oldest days.
    const rows = await this.prisma.securityEvent.findMany({
      where,
      select: { createdAt: true, blocked: true },
      orderBy: { createdAt: 'desc' },
      take: 50_000,
    });
    for (const row of rows) {
      const entry = days.get(dhakaDay(row.createdAt));
      if (entry) {
        entry[row.blocked ? 'blocked' : 'flagged'] += 1;
      }
    }
    return [...days.values()];
  }

  // ─── Lists ─────────────────────────────────────────────────────────────────

  async orders(query: SecurityQueryDto) {
    const where = this.orderWhere(query);
    const [items, total] = await Promise.all([
      this.prisma.orderSecurityAssessment.findMany({
        where,
        include: {
          order: {
            select: {
              orderNumber: true,
              status: true,
              totalAmount: true,
              shippingAddress: { select: { fullName: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.orderSecurityAssessment.count({ where }),
    ]);
    return paged(
      items.map(({ idempotencyKey: _key, reservationId: _reservation, order, ...row }) => ({
        ...row,
        orderNumber: order.orderNumber,
        orderStatus: order.status,
        customerName: order.shippingAddress.fullName,
        total: Number(order.totalAmount),
      })),
      total,
      query,
    );
  }

  /** The risk card on an order's page. Null for orders from before this feature. */
  async forOrder(orderId: string) {
    const row = await this.prisma.orderSecurityAssessment.findUnique({ where: { orderId } });
    if (!row) {
      return null;
    }
    const { idempotencyKey: _key, reservationId: _reservation, ...shown } = row;
    return shown;
  }

  async review(orderId: string, dto: ReviewOrderDto, actor: Actor) {
    const row = await this.prisma.orderSecurityAssessment.findUnique({
      where: { orderId },
      include: { order: { select: { orderNumber: true } } },
    });
    if (!row) {
      throw new NotFoundException('This order has no security check.');
    }
    const note = dto.note?.trim();
    await this.prisma.orderSecurityAssessment.update({
      where: { orderId },
      data: {
        reviewStatus: dto.decision,
        reviewNote: note || row.reviewNote,
        reviewedById: actor.id,
        reviewedByName: actor.name,
        reviewedAt: new Date(),
      },
    });
    await this.events.record(
      'REVIEW_DECISION',
      `Order ${dto.decision === 'APPROVED' ? 'marked safe' : 'marked as fraud'}${note ? `: ${note}` : ''}`,
      {
        orderId,
        orderNumber: row.order.orderNumber,
        phone: row.phone,
        ipAddress: row.ipAddress,
        deviceId: row.deviceId,
        riskScore: row.score,
        riskLevel: row.level,
        actorId: actor.id,
        actorName: actor.name,
      },
    );
    return this.forOrder(orderId);
  }

  async activity(query: SecurityQueryDto) {
    const where = this.eventWhere(query);
    const [items, total] = await Promise.all([
      this.prisma.securityEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.securityEvent.count({ where }),
    ]);
    return paged(items, total, query);
  }

  /** Devices that ordered in the chosen days, those with the most phone numbers first. */
  async devices(query: SecurityQueryDto) {
    const { start, end } = dayRange(query);
    const phone = query.phone ? (normalizeBdPhone(query.phone) ?? query.phone.trim()) : null;
    const ip = query.ip ? (normalizeIp(query.ip) ?? query.ip.trim()) : null;
    const where = Prisma.sql`"deviceId" IS NOT NULL AND "createdAt" >= ${start} AND "createdAt" < ${end}
      ${phone ? Prisma.sql`AND ("phone" = ${phone} OR "contactPhone" = ${phone})` : Prisma.empty}
      ${ip ? Prisma.sql`AND "ipAddress" = ${ip}` : Prisma.empty}`;
    const [items, totals] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          deviceId: string;
          orders: number;
          phones: string[];
          emails: string[];
          ips: string[];
          userAgent: string | null;
          lastAt: Date;
        }>
      >`
        SELECT "deviceId",
               COUNT(*)::int AS "orders",
               ARRAY_AGG(DISTINCT "phone") AS "phones",
               COALESCE(ARRAY_AGG(DISTINCT "email") FILTER (WHERE "email" IS NOT NULL), '{}') AS "emails",
               COALESCE(ARRAY_AGG(DISTINCT "ipAddress") FILTER (WHERE "ipAddress" IS NOT NULL), '{}') AS "ips",
               (ARRAY_AGG("userAgent" ORDER BY "createdAt" DESC))[1] AS "userAgent",
               MAX("createdAt") AS "lastAt"
        FROM "order_security_assessments"
        WHERE ${where}
        GROUP BY "deviceId"
        ORDER BY COUNT(DISTINCT "phone") DESC, COUNT(*) DESC, MAX("createdAt") DESC
        LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`,
      this.prisma.$queryRaw<Array<{ total: number }>>`
        SELECT COUNT(DISTINCT "deviceId")::int AS "total"
        FROM "order_security_assessments" WHERE ${where}`,
    ]);
    return paged(items, totals[0]?.total ?? 0, query);
  }

  // ─── Filters ───────────────────────────────────────────────────────────────

  private orderWhere(query: SecurityQueryDto): Prisma.OrderSecurityAssessmentWhereInput {
    const { start, end } = dayRange(query);
    const and: Prisma.OrderSecurityAssessmentWhereInput[] = [
      { createdAt: { gte: start, lt: end } },
    ];
    if (query.order) {
      const order = query.order.trim().replace(/^#/, '');
      and.push({
        OR: [
          { orderId: order },
          { order: { orderNumber: { contains: order, mode: 'insensitive' } } },
        ],
      });
    }
    if (query.phone) {
      const phone = normalizeBdPhone(query.phone) ?? query.phone.trim();
      and.push({ OR: [{ phone: { contains: phone } }, { contactPhone: { contains: phone } }] });
    }
    if (query.ip) {
      and.push({ ipAddress: { contains: normalizeIp(query.ip) ?? query.ip.trim() } });
    }
    if (query.level) {
      and.push({ level: query.level as SecurityRiskLevel });
    }
    if (query.review) {
      and.push({ reviewStatus: query.review as SecurityReviewStatus });
    }
    return { AND: and };
  }

  private eventWhere(query: SecurityQueryDto): Prisma.SecurityEventWhereInput {
    const { start, end } = dayRange(query);
    const order = query.order?.trim().replace(/^#/, '');
    return {
      createdAt: { gte: start, lt: end },
      ...(query.type ? { type: query.type as SecurityEventType } : {}),
      ...(query.level ? { riskLevel: query.level as SecurityRiskLevel } : {}),
      ...(query.phone
        ? { phone: { contains: normalizeBdPhone(query.phone) ?? query.phone.trim() } }
        : {}),
      ...(query.ip ? { ipAddress: { contains: normalizeIp(query.ip) ?? query.ip.trim() } } : {}),
      ...(order
        ? { OR: [{ orderId: order }, { orderNumber: { contains: order, mode: 'insensitive' } }] }
        : {}),
    };
  }
}
