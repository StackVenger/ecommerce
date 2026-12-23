import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  CourierConfiguration,
  CourierLookupStatus,
  CourierName,
  CustomerCourierHistory,
  Prisma,
} from '@prisma/client';

import { CourierConfigService, COURIERS, DEFAULT_CACHE_HOURS } from './courier-config.service';
import { CourierApiError, CourierLookupResult } from './courier-types';
import { courierUrls } from './courier-urls';
import {
  countsFromPercent,
  DeliveryLevel,
  deliveryLevel,
  leastCounts,
  OverallRate,
  overallRate,
  ParcelCounts,
} from './delivery-rate';
import { normalizeBdPhone } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';

/** A second refresh this soon after a good answer reuses it. */
const MIN_REFRESH_GAP_MS = 60_000;
/** Pause after the courier says its lookup limit is reached. */
const LIMIT_PAUSE_MS = 60 * 60_000;

export interface CourierHistoryView {
  courier: CourierName;
  /**
   * ok: figures to show. no_history: the courier has no parcels for them.
   * unavailable: lookup failed. not_checked: never looked up. off: turned off.
   */
  status: 'ok' | 'no_history' | 'unavailable' | 'not_checked' | 'off';
  /** Keys are saved. With status off: connected, but not switched on. */
  hasKeys: boolean;
  successRate: number | null;
  cancellationRate: number | null;
  level: DeliveryLevel | null;
  totalParcels: number | null;
  deliveredParcels: number | null;
  returnedParcels: number | null;
  /** Set instead of the counts when the courier only gave a step ("10+"). */
  leastParcels: ParcelCounts | null;
  volumeRange: string | null;
  riskLevel: string | null;
  riskScore: number | null;
  customerRating: string | null;
  fraudReports: number | null;
  fraudCategories: Record<string, number> | null;
  lastCheckedAt: Date | null;
  /** Why the latest attempt failed; older figures may still be shown. */
  error: string | null;
}

export interface CustomerDeliveryOverview {
  phone: string | null;
  couriers: CourierHistoryView[];
  overall: OverallRate;
}

export interface RefreshOutcome {
  courier: CourierName;
  result: 'updated' | 'no_history' | 'recent' | 'failed' | 'off';
  message: string | null;
}

/** 01712345678 -> 017****5678, for logs. */
export function maskPhone(phone: string): string {
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

const num = (v: Prisma.Decimal | null): number | null => (v === null ? null : Number(v));

@Injectable()
export class CourierHistoryService {
  private readonly logger = new Logger(CourierHistoryService.name);
  /** Lookups under way, so the same customer is never asked about twice at once. */
  private readonly running = new Map<string, Promise<RefreshOutcome>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configs: CourierConfigService,
  ) {}

  // ─── Reading (database only, never calls a courier) ───────────────────────

  async overviewsFor(phones: Array<string | null | undefined>) {
    const wanted = [...new Set(phones.map(normalizeBdPhone).filter((p): p is string => !!p))];
    const [configs, rows] = await Promise.all([
      this.configs.getAllRows(),
      wanted.length
        ? this.prisma.customerCourierHistory.findMany({ where: { customerPhone: { in: wanted } } })
        : Promise.resolve([] as CustomerCourierHistory[]),
    ]);
    return (raw: string | null | undefined): CustomerDeliveryOverview => {
      const phone = normalizeBdPhone(raw);
      const couriers = COURIERS.map((courier) =>
        toView(
          courier,
          configs.find((c) => c.courier === courier),
          rows.find((r) => r.courier === courier && r.customerPhone === phone),
        ),
      );
      return { phone, couriers, overall: overallRate(couriers) };
    };
  }

  async overviewForOrder(orderId: string): Promise<CustomerDeliveryOverview> {
    const phone = await this.orderPhone(orderId);
    return (await this.overviewsFor([phone]))(phone);
  }

  // ─── Lookups ──────────────────────────────────────────────────────────────

  /** Ask both couriers now (the Refresh button). One failing never stops the other. */
  async refreshForOrder(orderId: string) {
    const phone = await this.orderPhone(orderId);
    const outcomes = await this.lookup(phone, { orderId, force: true });
    return { outcomes, overview: (await this.overviewsFor([phone]))(phone) };
  }

  /** After a new order: ask only the couriers without a recent result. */
  async checkForOrder(orderId: string): Promise<RefreshOutcome[]> {
    return this.lookup(await this.orderPhone(orderId), { orderId, force: false });
  }

  private async lookup(
    rawPhone: string | null,
    opts: { orderId?: string; force: boolean },
  ): Promise<RefreshOutcome[]> {
    const phone = normalizeBdPhone(rawPhone);
    if (!phone) {
      return COURIERS.map((courier) => ({
        courier,
        result: 'failed',
        message: 'This order has no valid Bangladesh mobile number.',
      }));
    }
    const configs = await this.configs.getAllRows();
    return Promise.all(
      COURIERS.map((courier) => {
        const key = `${courier}:${phone}`;
        const underway = this.running.get(key);
        if (underway) {
          return underway;
        }
        const run = this.lookupOne(
          phone,
          courier,
          configs.find((c) => c.courier === courier),
          opts,
        )
          .catch((err: unknown): RefreshOutcome => {
            this.logger.error(
              `${courier} lookup for ${maskPhone(phone)} crashed: ${(err as Error).name}`,
            );
            return { courier, result: 'failed', message: 'The lookup could not be completed.' };
          })
          .finally(() => this.running.delete(key));
        this.running.set(key, run);
        return run;
      }),
    );
  }

  private async lookupOne(
    phone: string,
    courier: CourierName,
    config: CourierConfiguration | undefined,
    { orderId, force }: { orderId?: string; force: boolean },
  ): Promise<RefreshOutcome> {
    if (!config?.isEnabled || !config.credentials) {
      return { courier, result: 'off', message: null };
    }
    const where = { customerPhone_courier: { customerPhone: phone, courier } };
    const previous = await this.prisma.customerCourierHistory.findUnique({ where });
    const age = previous?.lastCheckedAt ? Date.now() - previous.lastCheckedAt.getTime() : Infinity;
    const maxAge = force
      ? MIN_REFRESH_GAP_MS
      : (config.cacheHours ?? DEFAULT_CACHE_HOURS) * 60 * 60_000;
    if (age < maxAge) {
      return { courier, result: 'recent', message: 'Checked recently: showing that result.' };
    }
    // Known problems are reported without spending another call on them.
    if (config.connectionStatus === 'FAILED') {
      return {
        courier,
        result: 'failed',
        message: `${config.connectionMessage ?? 'Not connected.'} Check Settings > Couriers.`,
      };
    }
    if (config.cooldownUntil && config.cooldownUntil.getTime() > Date.now()) {
      return {
        courier,
        result: 'failed',
        message: 'The lookup limit was reached. Try again in about an hour.',
      };
    }

    let answer: CourierLookupResult;
    try {
      const credentials = this.configs.credentials(config);
      answer = await this.configs
        .provider(courier)
        .lookup(phone, credentials, courierUrls(courier, config));
    } catch (err) {
      return this.recordFailure(phone, courier, orderId, err);
    }

    const now = new Date();
    const status: CourierLookupStatus = answer.hasHistory ? 'SUCCESS' : 'NO_HISTORY';
    // An empty answer does not erase figures the courier gave us before.
    const keepOld = !answer.hasHistory && hasFigures(previous);
    // Merchants can report a number that has no finished parcels, so these always count.
    const reports = {
      fraudReports: answer.stats.fraudReports,
      fraudCategories: answer.stats.fraudCategories ?? Prisma.DbNull,
    };
    const data = keepOld
      ? {
          ...reports,
          lookupStatus: 'NO_HISTORY' as const,
          lookupError: 'The latest check returned no history: showing the earlier result.',
          lastAttemptAt: now,
        }
      : {
          ...answer.stats,
          ...reports,
          lookupStatus: status,
          lookupError: null,
          lastCheckedAt: now,
          lastAttemptAt: now,
        };
    await this.prisma.customerCourierHistory.upsert({
      where,
      update: data,
      create: { customerPhone: phone, courier, ...data },
    });
    await this.log(phone, courier, orderId, status, null);
    return { courier, result: answer.hasHistory ? 'updated' : 'no_history', message: null };
  }

  private async recordFailure(
    phone: string,
    courier: CourierName,
    orderId: string | undefined,
    err: unknown,
  ): Promise<RefreshOutcome> {
    const known = err instanceof CourierApiError;
    const message = known ? err.message : 'The lookup could not be completed.';
    this.logger.warn(
      `${courier} lookup for ${maskPhone(phone)} failed: ${known ? err.code : (err as Error).name}`,
    );
    const now = new Date();
    // Only the attempt is recorded: earlier figures and their date stay.
    const attempt = { lookupStatus: 'FAILED' as const, lookupError: message, lastAttemptAt: now };
    await this.prisma.customerCourierHistory.upsert({
      where: { customerPhone_courier: { customerPhone: phone, courier } },
      update: attempt,
      create: { customerPhone: phone, courier, ...attempt },
    });
    await this.log(phone, courier, orderId, 'FAILED', message);
    if (known && err.code === 'AUTH') {
      await this.configs.markRejected(courier, message);
    }
    if (known && err.code === 'RATE_LIMITED') {
      await this.configs.markLimited(courier, new Date(now.getTime() + LIMIT_PAUSE_MS));
    }
    return { courier, result: 'failed', message };
  }

  private async log(
    customerPhone: string,
    courier: CourierName,
    orderId: string | undefined,
    requestStatus: CourierLookupStatus,
    errorMessage: string | null,
  ): Promise<void> {
    await this.prisma.courierLookupLog.create({
      data: { customerPhone, courier, orderId, requestStatus, errorMessage },
    });
  }

  /** The number the parcel goes to; the account's number only as a fallback. */
  private async orderPhone(orderId: string): Promise<string | null> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        guestPhone: true,
        shippingAddress: { select: { phone: true } },
        user: { select: { phone: true } },
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return pickOrderPhone(order);
  }

  // ─── Dashboard ────────────────────────────────────────────────────────────

  async summary() {
    const [rows, lookups, configs] = await Promise.all([
      this.prisma.customerCourierHistory.findMany({
        select: {
          customerPhone: true,
          successRate: true,
          deliveredParcels: true,
          returnedParcels: true,
          totalParcels: true,
          cancellationRate: true,
          volumeRange: true,
        },
      }),
      this.prisma.courierLookupLog.groupBy({ by: ['courier'], _count: { _all: true } }),
      this.configs.getAllRows(),
    ]);
    const customers = new Map<string, typeof rows>();
    for (const row of rows) {
      customers.set(row.customerPhone, [...(customers.get(row.customerPhone) ?? []), row]);
    }
    const counts = { high: 0, medium: 0, low: 0, unavailable: 0 };
    for (const list of customers.values()) {
      const { level } = overallRate(
        list.map((r) => ({
          successRate: num(r.successRate),
          ...parcelsOf(r),
        })),
      );
      counts[level ?? 'unavailable'] += 1;
    }
    const total = (c: CourierName) => lookups.find((l) => l.courier === c)?._count._all ?? 0;
    return {
      anyEnabled: configs.some((c) => c.isEnabled),
      customersChecked: customers.size,
      ...counts,
      pathaoLookups: total('PATHAO'),
      steadfastLookups: total('STEADFAST'),
    };
  }
}

/** The phone couriers will call for this order: delivery address first. */
export function pickOrderPhone(order: {
  guestPhone?: string | null;
  shippingAddress?: { phone: string } | null;
  user?: { phone: string | null } | null;
}): string | null {
  const all = [order.shippingAddress?.phone, order.guestPhone, order.user?.phone];
  return all.find((p) => normalizeBdPhone(p)) ?? all.find((p) => !!p) ?? null;
}

function hasFigures(row: CustomerCourierHistory | null | undefined): boolean {
  return (
    !!row &&
    (row.successRate !== null || (!!row.customerRating && row.customerRating !== 'new_customer'))
  );
}

type ParcelRow = Pick<
  CustomerCourierHistory,
  | 'totalParcels'
  | 'deliveredParcels'
  | 'returnedParcels'
  | 'successRate'
  | 'cancellationRate'
  | 'volumeRange'
>;

/** The courier's own counts, or else the ones its percentages stand for. */
function parcelsOf(row: ParcelRow | undefined) {
  const figures = {
    volumeRange: row?.volumeRange ?? null,
    successRate: row ? num(row.successRate) : null,
    cancellationRate: row ? num(row.cancellationRate) : null,
  };
  const given = !!row && row.deliveredParcels !== null && row.returnedParcels !== null;
  const counts = given ? null : countsFromPercent(figures);
  return {
    totalParcels: counts?.total ?? row?.totalParcels ?? null,
    deliveredParcels: counts?.delivered ?? row?.deliveredParcels ?? null,
    returnedParcels: counts?.returned ?? row?.returnedParcels ?? null,
    leastParcels: given || counts ? null : leastCounts(figures),
  };
}

function toView(
  courier: CourierName,
  config: CourierConfiguration | undefined,
  row: CustomerCourierHistory | undefined,
): CourierHistoryView {
  const successRate = row ? num(row.successRate) : null;
  let status: CourierHistoryView['status'];
  if (hasFigures(row)) {
    status = 'ok'; // Saved figures stay useful even if the courier is turned off later.
  } else if (row?.lastCheckedAt) {
    status = 'no_history';
  } else if (!config?.isEnabled) {
    status = 'off';
  } else {
    status = row ? 'unavailable' : 'not_checked';
  }
  return {
    courier,
    status,
    hasKeys: !!config?.credentials,
    successRate,
    cancellationRate: row ? num(row.cancellationRate) : null,
    level: deliveryLevel(successRate),
    ...parcelsOf(row),
    volumeRange: row?.volumeRange ?? null,
    riskLevel: row?.riskLevel ?? null,
    riskScore: row ? num(row.riskScore) : null,
    customerRating: row?.customerRating ?? null,
    fraudReports: row?.fraudReports ?? null,
    fraudCategories: (row?.fraudCategories ?? null) as Record<string, number> | null,
    lastCheckedAt: row?.lastCheckedAt ?? null,
    error: row?.lookupError ?? null,
  };
}
