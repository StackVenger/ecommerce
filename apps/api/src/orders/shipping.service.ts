import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';

import { canonicalPlace, divisionOf, isDivision } from '../common/bd-geography';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

/**
 * Delivery zones. "Inside" is the store's home city (admin setting
 * SHIPPING.home_city / SHIPPING.home_districts, e.g. Chattogram for Veyborn,
 * Dhaka for the main store); everything else is "outside".
 */
export enum ShippingZone {
  INSIDE_CITY = 'INSIDE_CITY',
  OUTSIDE_CITY = 'OUTSIDE_CITY',
}

/**
 * Shipping method with cost and delivery estimate.
 *
 * `baseCost` is the rate-card cost before free-shipping is applied;
 * `cost` is the effective cost the customer pays (0 when isFree).
 * Keeping both lets the storefront strike-through the original price
 * once the order crosses the configured threshold.
 */
export interface ShippingMethod {
  id: string;
  name: string;
  zone: ShippingZone;
  baseCost: number;
  cost: number;
  estimatedDays: string;
  freeAbove: number;
  isFree: boolean;
}

/**
 * Shipping cost calculation result.
 */
export interface ShippingCalculation {
  zone: ShippingZone;
  /** Human label for the zone, e.g. "Inside Chattogram". */
  zoneLabel: string;
  homeCity: string;
  methods: ShippingMethod[];
  subtotal: number;
  qualifiesForFreeShipping: boolean;
  freeShippingThreshold: number;
}

/** The admin's delivery rate card (SHIPPING.* settings). */
export interface ShippingRateCard {
  homeCity: string;
  homeDistricts: string[];
  /** Division charged at the inside rate (all its districts), or null. */
  homeDivision: string | null;
  /** The admin's own standard charge per district (standard spelling). */
  districtRates: Record<string, number>;
  standardInside: number;
  standardOutside: number;
  expressInside: number;
  expressOutside: number;
  standardInsideDays: string;
  standardOutsideDays: string;
  expressInsideDays: string;
  expressOutsideDays: string;
}

@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  private async getRateCard(): Promise<ShippingRateCard> {
    const { shipping } = await this.settings.getPublicSettings();
    const homeCity = canonicalPlace(shipping.home_city) ?? shipping.home_city;
    const homeDistricts = shipping.home_districts
      .map((d) => canonicalPlace(d))
      .filter((d): d is string => d !== null);
    const division = canonicalPlace(shipping.home_division);
    return {
      homeCity,
      homeDistricts: homeDistricts.length > 0 ? homeDistricts : [homeCity],
      homeDivision: division && isDivision(division) ? division : null,
      districtRates: Object.fromEntries(
        Object.entries(shipping.district_rates ?? {})
          .map(([d, rate]) => [canonicalPlace(d), rate] as const)
          .filter((e): e is readonly [string, number] => e[0] !== null),
      ),
      standardInside: shipping.standard_inside,
      standardOutside: shipping.standard_outside,
      expressInside: shipping.express_inside,
      expressOutside: shipping.express_outside,
      standardInsideDays: shipping.standard_inside_days,
      standardOutsideDays: shipping.standard_outside_days,
      expressInsideDays: shipping.express_inside_days,
      expressOutsideDays: shipping.express_outside_days,
    };
  }

  /**
   * Zone for a delivery district. Throws 400 for a place that is not a
   * Bangladeshi district or division, rather than guessing a price.
   */
  async getShippingZone(place: string): Promise<ShippingZone> {
    const card = await this.getRateCard();
    return this.zoneFor(place, card);
  }

  private zoneFor(place: string, card: ShippingRateCard): ShippingZone {
    const name = canonicalPlace(place);
    if (!name) {
      throw new BadRequestException(`Unknown delivery district: "${place.slice(0, 40)}"`);
    }
    if (card.homeDivision) {
      // Division mode: every district of that division is "inside".
      return divisionOf(name) === card.homeDivision
        ? ShippingZone.INSIDE_CITY
        : ShippingZone.OUTSIDE_CITY;
    }
    return card.homeDistricts.includes(name) ? ShippingZone.INSIDE_CITY : ShippingZone.OUTSIDE_CITY;
  }

  /**
   * Read the admin-configured free-shipping policy. Returns a disabled
   * policy (threshold = +Infinity) if the toggle is off so no caller has
   * to special-case the disabled state.
   */
  private async getFreeShippingPolicy(): Promise<{ enabled: boolean; threshold: number }> {
    try {
      const pub = await this.settings.getPublicSettings();
      return {
        enabled: pub.shipping.enable_free_shipping,
        threshold: pub.shipping.enable_free_shipping
          ? pub.shipping.free_shipping_threshold
          : Number.POSITIVE_INFINITY,
      };
    } catch (err) {
      this.logger.warn(
        `Failed to load shipping settings, defaulting to disabled: ${(err as Error).message}`,
      );
      return { enabled: false, threshold: Number.POSITIVE_INFINITY };
    }
  }

  /**
   * Resolve the cart subtotal for a user. Mirrors the cart service's own
   * calculation (item.price × quantity) — the cart locks in the line
   * price at add-to-cart time, which can differ from the current product
   * price (variant pricing, sales, etc).
   */
  private async getCartSubtotal(userId?: string, sessionId?: string): Promise<number> {
    if (!userId && !sessionId) {
      return 0;
    }
    const cart = await this.prisma.cart.findFirst({
      where: userId ? { userId } : { sessionId, userId: null },
      include: { items: true },
    });
    if (!cart) {
      return 0;
    }
    return cart.items.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0);
  }

  private buildCalculation(
    zone: ShippingZone,
    card: ShippingRateCard,
    subtotal: number,
    threshold: number,
    district?: string,
  ): ShippingCalculation {
    const inside = zone === ShippingZone.INSIDE_CITY;
    const area = card.homeDivision ? `${card.homeDivision} Division` : card.homeCity;
    // A charge the admin set for this district wins over inside/outside.
    const place = canonicalPlace(district);
    const ownRate = place !== null ? card.districtRates[place] : undefined;
    const zoneLabel = ownRate !== undefined ? place! : `${inside ? 'Inside' : 'Outside'} ${area}`;
    const standard = ownRate ?? (inside ? card.standardInside : card.standardOutside);
    const express = inside ? card.expressInside : card.expressOutside;
    const qualifiesForFreeShipping = subtotal >= threshold;

    const methods: ShippingMethod[] = [
      {
        id: 'standard',
        name: `Standard Delivery (${zoneLabel})`,
        zone,
        baseCost: standard,
        cost: qualifiesForFreeShipping ? 0 : standard,
        estimatedDays: inside ? card.standardInsideDays : card.standardOutsideDays,
        freeAbove: threshold,
        isFree: qualifiesForFreeShipping,
      },
    ];
    // Express is optional (a rate of 0 hides it) and always paid: free
    // delivery covers standard only, as the storefront copy says.
    if (express > 0) {
      methods.push({
        id: 'express',
        name: `Express Delivery (${zoneLabel})`,
        zone,
        baseCost: express,
        cost: express,
        estimatedDays: inside ? card.expressInsideDays : card.expressOutsideDays,
        freeAbove: threshold,
        isFree: false,
      });
    }

    return {
      zone,
      zoneLabel,
      homeCity: card.homeCity,
      methods,
      subtotal,
      qualifiesForFreeShipping,
      freeShippingThreshold: threshold,
    };
  }

  /**
   * Calculate shipping cost for a given address.
   *
   * GET /shipping/calculate?addressId=x[&subtotal=3000]
   */
  async calculateShipping(
    addressId: string,
    userId?: string,
    providedSubtotal?: number,
    sessionId?: string,
  ): Promise<ShippingCalculation> {
    const where: any = { id: addressId };
    if (userId) {
      where.userId = userId;
    }

    const address = await this.prisma.address.findFirst({ where });

    if (!address) {
      throw new NotFoundException('Address not found');
    }

    const card = await this.getRateCard();
    const zone = this.zoneFor(address.district, card);
    const district = address.district;

    // Trust the caller's subtotal when given (it matches what the cart
    // sidebar displayed), else recompute from the persisted cart.
    const subtotal =
      providedSubtotal !== undefined && providedSubtotal >= 0
        ? providedSubtotal
        : await this.getCartSubtotal(userId, sessionId);

    const policy = await this.getFreeShippingPolicy();
    return this.buildCalculation(zone, card, subtotal, policy.threshold, district);
  }

  /**
   * Calculate shipping methods by division name (for guests without a
   * saved address). Accepts an optional subtotal/session so free shipping
   * applies consistently for guests as well as authenticated buyers.
   */
  async calculateShippingByDivision(
    district: string,
    opts?: { subtotal?: number; sessionId?: string; userId?: string },
  ): Promise<ShippingCalculation> {
    const card = await this.getRateCard();
    const zone = this.zoneFor(district, card);

    const subtotal =
      opts?.subtotal !== undefined && opts.subtotal >= 0
        ? opts.subtotal
        : await this.getCartSubtotal(opts?.userId, opts?.sessionId);

    const policy = await this.getFreeShippingPolicy();
    return this.buildCalculation(zone, card, subtotal, policy.threshold, district);
  }
}
