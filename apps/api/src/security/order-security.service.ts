import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { BlacklistService } from './blacklist.service';
import { addressHash, ClientContext, customerIp, normalizeEmail, productsHash } from './identity';
import {
  ago,
  AttemptIdentity,
  OrderLimitsService,
  Reservation,
  subjectWhere,
} from './order-limits.service';
import { RiskFacts, RiskResult, scoreRisk } from './risk-score';
import { RiskRuleKey, SecurityConfig } from './security-config';
import { SecurityEventsService } from './security-events.service';
import { LoadedSecurity, SecuritySettingsService } from './security-settings.service';
import { TurnstileService } from './turnstile.service';
import { normalizeBdPhone } from '../common/bd-phone';
import { PrismaService } from '../prisma/prisma.service';

export interface OrderAttempt {
  deliveryPhone?: string | null;
  contactPhone?: string | null;
  email?: string | null;
  items: Array<{ productId: string; variantId?: string | null }>;
  address: { addressLine1?: string | null; area?: string | null; district?: string | null };
  client: ClientContext;
}

export interface ScreenedOrder {
  /** Saved with the order, in the order's own transaction. */
  assessment: Omit<Prisma.OrderSecurityAssessmentUncheckedCreateInput, 'orderId'>;
  /** Shown to the customer after ordering ("allow with warning"). */
  warning: string | null;
  /** The order was not created after all: give its places back. */
  release: () => Promise<void>;
  /** The order exists now. */
  confirm: (order: { id: string; orderNumber: string }) => Promise<void>;
}

const CONTACT_US = 'Please call or message us and we will help you order.';

/** The customer gets a plain message; the exact rule stays in the admin log. */
function refuse(status: HttpStatus, errorCode: string, message: string): HttpException {
  return new HttpException({ statusCode: status, errorCode, message }, status);
}

function inWords(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) {
    return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  }
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

const SUBJECT_TEXT = {
  phone: 'phone number',
  ip: 'IP address',
  device: 'device',
  email: 'email account',
} as const;

/**
 * Decides whether an order may be placed. Runs inside OrdersService.createOrder,
 * so every way of ordering passes through it. Everything it uses is counted or
 * looked up here; nothing about risk is accepted from the browser.
 */
@Injectable()
export class OrderSecurityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SecuritySettingsService,
    private readonly limits: OrderLimitsService,
    private readonly blacklist: BlacklistService,
    private readonly turnstile: TurnstileService,
    private readonly events: SecurityEventsService,
  ) {}

  /** A checkout that failed for another reason (bad address, no stock…). */
  async noteFailedCheckout(client: ClientContext): Promise<void> {
    const { config } = await this.settings.load();
    await this.limits.noteFailure(
      { deviceId: client.deviceId, ip: customerIp(client.ip) },
      config.captcha.failureWindowMinutes,
    );
  }

  /** Throws when the order must not be placed. */
  async screen(attempt: OrderAttempt): Promise<ScreenedOrder> {
    const loaded = await this.settings.load();
    const who = this.identify(attempt);
    try {
      await this.checkBlacklist(who, attempt.client);
      const reservation = await this.limits.reserve(who, loaded.config);
      try {
        return await this.decide(loaded, who, attempt.client, reservation);
      } catch (err) {
        await reservation.release();
        throw err;
      }
    } catch (err) {
      // Asking for the CAPTCHA is not a failed attempt.
      if (!(err instanceof HttpException) || errorCodeOf(err) !== 'CAPTCHA_REQUIRED') {
        await this.limits.noteFailure(who, loaded.config.captcha.failureWindowMinutes);
      }
      throw err;
    }
  }

  private identify(attempt: OrderAttempt): AttemptIdentity {
    // A number that can't be read can't be checked either, so it is never skipped.
    const phones = [attempt.deliveryPhone, attempt.contactPhone]
      .filter((p) => !!p?.trim())
      .map((p) => {
        const phone = normalizeBdPhone(p);
        if (!phone) {
          throw new BadRequestException(
            'Please enter a valid Bangladeshi mobile number for the contact and delivery phone.',
          );
        }
        return phone;
      });
    if (phones.length === 0) {
      throw new BadRequestException('Phone number is required');
    }
    return {
      phones: [...new Set(phones)],
      email: normalizeEmail(attempt.email),
      ip: customerIp(attempt.client.ip),
      deviceId: attempt.client.deviceId ?? null,
      productsHash: productsHash(attempt.items),
      addressHash: addressHash(attempt.address),
    };
  }

  private async checkBlacklist(who: AttemptIdentity, client: ClientContext): Promise<void> {
    const entry = await this.blacklist.findMatch(who);
    if (!entry) {
      return;
    }
    await this.events.record(
      'BLACKLIST_BLOCK',
      `Blocked ${entry.type.toLowerCase()} tried to order`,
      {
        ...this.identifiers(who, client),
        blocked: true,
        metadata: { blacklistEntryId: entry.id, value: entry.value },
      },
    );
    throw refuse(
      HttpStatus.FORBIDDEN,
      'ORDER_RESTRICTED',
      `We can't accept this order online. ${CONTACT_US}`,
    );
  }

  private async decide(
    { config, captchaSecret }: LoadedSecurity,
    who: AttemptIdentity,
    client: ClientContext,
    reservation: Reservation,
  ): Promise<ScreenedOrder> {
    if (reservation.denied) {
      await this.refuseOverLimit(who, client, reservation);
    }
    const repeats = reservation.duplicates.length;
    if (repeats > 0 && config.duplicates.action === 'BLOCK') {
      await this.events.record('DUPLICATE_ORDER', 'Same order submitted again; refused', {
        ...this.identifiers(who, client),
        blocked: true,
      });
      throw refuse(
        HttpStatus.CONFLICT,
        'DUPLICATE_ORDER',
        `We already have this order. To order the same items again, please wait ${inWords(config.duplicates.windowMinutes * 60)} or contact us.`,
      );
    }

    const risk = scoreRisk(await this.facts(who, config, repeats), config.risk);
    const action = config.risk.actions[risk.level];
    if (action === 'RESTRICT') {
      await this.restrict(who, client, risk, config);
    }

    const suspicious = risk.level !== 'LOW';
    const limitReached = reservation.hits.length > 0;
    const review: string[] = [];
    if (action === 'REVIEW') {
      review.push(`${risk.level.toLowerCase()} risk score (${risk.score})`);
    }
    if (repeats > 0 && config.duplicates.action === 'FLAG') {
      review.push('duplicate of a recent order');
    }

    const captcha = await this.checkCaptcha(config, captchaSecret, who, client, {
      verify: action === 'VERIFY' || limitReached,
      suspicious,
    });
    // Extra verification was wanted but could not be done: a person checks the order.
    if (captcha === 'unavailable' || (captcha === 'off' && (action === 'VERIFY' || limitReached))) {
      review.push(
        limitReached
          ? 'order limit reached'
          : `${risk.level.toLowerCase()} risk score (${risk.score})`,
      );
    }

    return {
      warning:
        repeats > 0 && config.duplicates.action === 'ALLOW'
          ? 'This looks the same as another recent order. If you ordered twice by mistake, please contact us.'
          : null,
      release: reservation.release,
      assessment: {
        reservationId: reservation.id,
        phone: who.phones[0] ?? '',
        contactPhone: who.phones[1] ?? null,
        email: who.email,
        ipAddress: who.ip,
        deviceId: who.deviceId,
        userAgent: client.userAgent?.slice(0, 500) ?? null,
        productsHash: who.productsHash,
        addressHash: who.addressHash,
        score: risk.score,
        level: risk.level,
        reasons: risk.reasons as unknown as Prisma.InputJsonArray,
        captchaPassed: captcha === 'passed',
        reviewStatus: review.length > 0 ? 'PENDING' : 'NOT_REQUIRED',
        reviewNote: review.length > 0 ? `Needs review: ${[...new Set(review)].join(', ')}` : null,
      },
      confirm: async (order) => {
        const about = {
          ...this.identifiers(who, client),
          orderId: order.id,
          orderNumber: order.orderNumber,
          riskScore: risk.score,
          riskLevel: risk.level,
        };
        if (repeats > 0) {
          await this.events.record(
            'DUPLICATE_ORDER',
            'Same order as a recent one; accepted',
            about,
          );
        }
        for (const hit of reservation.hits) {
          await this.events.record('RATE_LIMIT', `${this.limitText(hit.rule)}; accepted`, about);
        }
        if (suspicious) {
          const why = risk.reasons.map((r) => `${r.detail} (+${r.points})`).join('; ');
          await this.events.record('SUSPICIOUS_ORDER', why, about);
        }
        await this.limits.clearFailures(who.deviceId);
      },
    };
  }

  private async refuseOverLimit(
    who: AttemptIdentity,
    client: ClientContext,
    reservation: Reservation,
  ): Promise<never> {
    const blocking = reservation.hits.filter((h) => h.rule.action === 'BLOCK');
    await this.events.record(
      'RATE_LIMIT',
      `${blocking.map((h) => this.limitText(h.rule)).join('; ')}; refused`,
      { ...this.identifiers(who, client), blocked: true },
    );
    const wait = Math.max(...blocking.map((h) => h.retryAfterSeconds));
    throw refuse(
      HttpStatus.TOO_MANY_REQUESTS,
      'ORDER_LIMIT',
      `Too many orders in a short time. Please try again in ${inWords(wait)}, or call us to order now.`,
    );
  }

  private async restrict(
    who: AttemptIdentity,
    client: ClientContext,
    risk: RiskResult,
    config: SecurityConfig,
  ): Promise<never> {
    const why = risk.reasons.map((r) => `${r.detail} (+${r.points})`).join('; ');
    const minutes = config.risk.restrictionMinutes;
    await this.events.record('TEMPORARY_RESTRICTION', `Order refused: ${why}`, {
      ...this.identifiers(who, client),
      blocked: true,
      riskScore: risk.score,
      riskLevel: risk.level,
    });
    if (minutes > 0 && who.deviceId) {
      // Only the device. Other customers may be behind the IP address, and anyone
      // can type someone else's phone number, which would lock that person out.
      // Staff can still block a phone by hand.
      await this.blacklist.restrict(
        [{ type: 'DEVICE', value: who.deviceId }],
        minutes,
        `Automatic: risk score ${risk.score}`,
      );
    }
    throw refuse(
      HttpStatus.FORBIDDEN,
      'ORDER_RESTRICTED',
      `We can't accept this order online right now. ${CONTACT_US}`,
    );
  }

  /** off: no CAPTCHA was needed, or it isn't set up. */
  private async checkCaptcha(
    config: SecurityConfig,
    secret: string | null,
    who: AttemptIdentity,
    client: ClientContext,
    need: { verify: boolean; suspicious: boolean },
  ): Promise<'off' | 'passed' | 'unavailable'> {
    if (!secret) {
      return 'off';
    }
    const { onSuspicious, afterFailures, failureThreshold } = config.captcha;
    const wanted =
      need.verify ||
      (onSuspicious && need.suspicious) ||
      (afterFailures && (await this.failedOften(who, failureThreshold)));
    if (!wanted) {
      return 'off';
    }
    if (!client.captchaToken) {
      throw refuse(
        HttpStatus.FORBIDDEN,
        'CAPTCHA_REQUIRED',
        'Please complete the security check to place your order.',
      );
    }
    const result = await this.turnstile.verify(client.captchaToken, secret, client.ip);
    if (result === 'failed') {
      await this.events.record('CAPTCHA_FAILED', 'CAPTCHA token was not accepted by Cloudflare', {
        ...this.identifiers(who, client),
        blocked: true,
      });
      throw refuse(
        HttpStatus.FORBIDDEN,
        'CAPTCHA_FAILED',
        'The security check did not pass. Please try it again.',
      );
    }
    return result;
  }

  private async failedOften(who: AttemptIdentity, threshold: number): Promise<boolean> {
    const { device, ip } = await this.limits.failures(who);
    // A script drops its cookies, so the IP counts too, with room for a shared network.
    return device >= threshold || ip >= threshold * 3;
  }

  /** Counts for the risk rules; the current order is included in each. */
  private async facts(
    who: AttemptIdentity,
    config: SecurityConfig,
    repeats: number,
  ): Promise<RiskFacts> {
    const { rules } = config.risk;
    const since = (key: RiskRuleKey) => ({ gt: ago(rules[key].windowHours * 60 * 60_000) });
    const assessments = this.prisma.orderSecurityAssessment;
    const phoneWhere = { OR: who.phones.map((p) => subjectWhere('phone', p)) };
    const samePersonEvents: Prisma.SecurityEventWhereInput[] = [
      { phone: { in: who.phones } },
      ...(who.deviceId ? [{ deviceId: who.deviceId }] : []),
    ];
    const useIp = who.ip && !config.trustedIps.includes(who.ip);

    const [
      phoneOrders,
      ipOrders,
      onDevicePhones,
      onDeviceEmails,
      blockedRepeats,
      refused,
      neighbours,
      captcha,
    ] = await Promise.all([
      assessments.count({ where: { ...phoneWhere, createdAt: since('phoneOrders') } }),
      useIp
        ? assessments.count({ where: { ipAddress: who.ip, createdAt: since('ipOrders') } })
        : -1,
      who.deviceId
        ? assessments.findMany({
            where: { deviceId: who.deviceId, createdAt: since('devicePhones') },
            distinct: ['phone'],
            select: { phone: true },
          })
        : [],
      who.deviceId && who.email
        ? assessments.findMany({
            where: {
              deviceId: who.deviceId,
              email: { not: null },
              createdAt: since('deviceEmails'),
            },
            distinct: ['email'],
            select: { email: true },
          })
        : [],
      this.prisma.securityEvent.count({
        where: {
          type: 'DUPLICATE_ORDER',
          blocked: true,
          createdAt: since('duplicateAttempts'),
          OR: samePersonEvents,
        },
      }),
      // Came back without ever being delivered. Returns after delivery don't count.
      this.prisma.order.count({
        where: {
          status: 'RETURNED',
          deliveredAt: null,
          createdAt: since('refusedDeliveries'),
          OR: [
            { guestPhone: { in: who.phones } },
            { shippingAddress: { phone: { in: who.phones } } },
          ],
        },
      }),
      who.addressHash
        ? assessments.findMany({
            where: {
              addressHash: who.addressHash,
              createdAt: since('addressCustomers'),
              phone: { notIn: who.phones },
            },
            distinct: ['phone'],
            select: { phone: true, email: true },
          })
        : [],
      this.prisma.securityEvent.count({
        where: {
          type: 'CAPTCHA_FAILED',
          createdAt: since('captchaFailures'),
          OR: samePersonEvents,
        },
      }),
    ]);

    const others = neighbours.filter((n) => !n.email || n.email !== who.email);
    return {
      phoneOrders: phoneOrders + 1,
      ipOrders: ipOrders + 1,
      devicePhones: new Set([...onDevicePhones.map((r) => r.phone), who.phones[0]]).size,
      deviceEmails: who.email
        ? new Set([...onDeviceEmails.map((r) => r.email), who.email]).size
        : 0,
      duplicateAttempts: repeats + blockedRepeats > 0 ? repeats + blockedRepeats + 1 : 0,
      refusedDeliveries: refused,
      addressCustomers: new Set(others.map((n) => n.email ?? n.phone)).size + 1,
      captchaFailures: captcha,
    };
  }

  private limitText(rule: SecurityConfig['rateLimits'][number]): string {
    return `Limit of ${rule.maxOrders} orders in ${rule.windowMinutes} minutes per ${SUBJECT_TEXT[rule.subject]} reached`;
  }

  private identifiers(who: AttemptIdentity, client: ClientContext) {
    return {
      phone: who.phones[0],
      email: who.email,
      ipAddress: who.ip,
      deviceId: who.deviceId,
      userAgent: client.userAgent,
    };
  }
}

export function errorCodeOf(err: HttpException): string | undefined {
  const body = err.getResponse();
  return typeof body === 'object' ? (body as { errorCode?: string }).errorCode : undefined;
}
