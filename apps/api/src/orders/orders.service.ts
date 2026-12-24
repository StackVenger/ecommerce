import { randomBytes } from 'crypto';

import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Address, OrderSource, Prisma } from '@prisma/client';

import { ShippingService } from './shipping.service';
import { checkDistrictDivision } from '../common/bd-geography';
import { normalizeBdPhone } from '../common/bd-phone';
import {
  COUPON_NOT_FOR_CART,
  COUPON_SIGN_IN_REQUIRED,
  calculateCouponDiscount,
  couponEligibleAmount,
  couponMinimumError,
  isScopedCoupon,
} from '../coupons/coupon-discount';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { stockUpdateFor } from '../products/stock';
import { CheckoutDto, PaymentMethod } from './dto/checkout.dto';
import { ManualOrderDto } from './dto/manual-order.dto';
import {
  UpdateOrderStatusDto,
  OrderStatus,
  ORDER_STATUS_TRANSITIONS,
} from './dto/update-order-status.dto';
import { customerOrderUrl } from './order-links';
import { ORDER_PLACED, type OrderPlacedEvent } from '../notifications/notification-events';
import { ClientContext } from '../security/identity';
import { OrderSecurityService, ScreenedOrder } from '../security/order-security.service';
import { SettingsService } from '../settings/settings.service';

/**
 * Recompute Product.status based on effective stock. Duplicated from
 * products.service.ts (where the canonical implementation lives) to keep
 * orders.service free of cross-module dependencies — adding ProductsService
 * here would create a circular import path. Keep the two implementations
 * in lockstep when modifying.
 */
async function recomputeProductStatus(
  tx: Prisma.TransactionClient,
  productId: string,
): Promise<void> {
  const product = await tx.product.findUnique({
    where: { id: productId },
    select: {
      status: true,
      quantity: true,
      variants: { where: { isActive: true }, select: { quantity: true } },
    },
  });
  if (!product) {
    return;
  }
  const data = stockUpdateFor(product);
  if (data) {
    await tx.product.update({ where: { id: productId }, data });
  }
}

/**
 * Validation result for a single cart item during checkout.
 */
interface ItemValidation {
  productId: string;
  variantId?: string;
  name: string;
  requestedQuantity: number;
  availableStock: number;
  unitPrice: number;
  lineTotal: number;
  inStock: boolean;
}

/**
 * Complete checkout validation result.
 */
interface CheckoutValidation {
  valid: boolean;
  items: ItemValidation[];
  subtotal: number;
  discount: number;
  shippingCost: number;
  total: number;
  errors: string[];
  /** Non-blocking notices — e.g. cart snapshot price differs from current live price. */
  warnings: string[];
}

/**
 * Pagination options for order listings.
 */
interface PaginationOptions {
  page: number;
  limit: number;
  /** Only orders in this status; unknown values are ignored. */
  status?: string;
}

/**
 * Statuses that allow cancellation by the customer.
 */
const CUSTOMER_CANCELLABLE_STATUSES = [OrderStatus.PENDING, OrderStatus.CONFIRMED];

/**
 * Statuses that allow cancellation by an admin.
 */
const ADMIN_CANCELLABLE_STATUSES = [
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
];

/** Bangladeshi mobile number, optionally prefixed with 88 / +88. */
const BD_MOBILE_REGEX = /^(?:\+?88)?01[3-9]\d{8}$/;

/** Characters for order-number suffixes: no 0/O or 1/I/L to misread. */
const ORDER_SUFFIX_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function randomOrderSuffix(length = 5): string {
  const bytes = randomBytes(length);
  let out = '';
  for (const b of bytes) {
    out += ORDER_SUFFIX_ALPHABET[b % ORDER_SUFFIX_ALPHABET.length];
  }
  return out;
}

/** YYMMDD of the given moment in Asia/Dhaka (UTC+6, no daylight saving). */
export function dhakaDateStamp(at: Date): string {
  const dhaka = new Date(at.getTime() + 6 * 60 * 60 * 1000);
  const yy = String(dhaka.getUTCFullYear() % 100).padStart(2, '0');
  const mm = String(dhaka.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dhaka.getUTCDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

export { normalizeBdPhone };

/** The cart as createOrder reads it: first photo for the snapshot, variant SKU and name. */
const checkoutCartInclude = {
  items: {
    include: {
      product: {
        include: {
          images: { orderBy: { sortOrder: 'asc' }, take: 1, select: { url: true } },
        },
      },
      // A variant line records the variant's own SKU and name.
      variant: { select: { sku: true, name: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.CartInclude;
type CheckoutCart = Prisma.CartGetPayload<{ include: typeof checkoutCartInclude }>;

/** The COD order-total limit in force; 0 means no limit. */
export function effectiveCodLimit(payment: {
  max_cod_amount: number;
  cod_limit_enabled: boolean;
}): number {
  return payment.cod_limit_enabled && payment.max_cod_amount > 0 ? payment.max_cod_amount : 0;
}

const roundMoney = (n: number) => Math.round(n * 100) / 100;

/** A source from a filter, or undefined for "all" and unknown values. */
function orderSource(value?: string): OrderSource | undefined {
  return Object.values(OrderSource).find((s) => s === value);
}

const MAX_ORDER_NUMBER_ATTEMPTS = 10;

/** True when an insert failed because another order already took this order number. */
export function isOrderNumberConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    String((error.meta as { target?: unknown } | undefined)?.target ?? '').includes('orderNumber')
  );
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly shippingService: ShippingService,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
    private readonly settingsService: SettingsService,
    private readonly security: OrderSecurityService,
  ) {}

  // ─── Stock commitment helpers ──────────────────────────────────────────────
  //
  // Stock is decremented at order placement and (defensively) at PENDING →
  // CONFIRMED transition for any order whose stockCommitted flag is false.
  // Cancellation only restores stock when the flag is true so legacy orders
  // that were never decremented don't get a phantom restore.
  //
  // Both helpers MUST be called inside a Prisma $transaction so failures
  // (insufficient stock) roll back atomically.

  private async commitOrderStock(
    tx: Prisma.TransactionClient,
    items: Array<{
      productId: string;
      variantId: string | null;
      quantity: number;
      productName?: string | null;
    }>,
  ): Promise<Set<string>> {
    const touched = new Set<string>();
    for (const item of items) {
      const label = item.productName ?? 'item';
      // Decrement only when enough stock is left: one atomic statement, so
      // two buyers of the last unit cannot both succeed (the database also
      // refuses negative stock).
      if (item.variantId) {
        const { count } = await tx.productVariant.updateMany({
          where: { id: item.variantId, quantity: { gte: item.quantity } },
          data: { quantity: { decrement: item.quantity } },
        });
        if (count === 0) {
          throw new ConflictException(
            `Sorry, the option you chose for "${label}" has just sold out.`,
          );
        }
      } else {
        const { count } = await tx.product.updateMany({
          where: { id: item.productId, quantity: { gte: item.quantity } },
          data: { quantity: { decrement: item.quantity } },
        });
        if (count === 0) {
          throw new ConflictException(`Sorry, "${label}" has just sold out.`);
        }
      }
      touched.add(item.productId);
    }
    return touched;
  }

  private async restoreOrderStock(
    tx: Prisma.TransactionClient,
    items: Array<{
      productId: string;
      variantId: string | null;
      quantity: number;
    }>,
  ): Promise<Set<string>> {
    const touched = new Set<string>();
    for (const item of items) {
      if (item.variantId) {
        await tx.productVariant.update({
          where: { id: item.variantId },
          data: { quantity: { increment: item.quantity } },
        });
      } else {
        await tx.product.update({
          where: { id: item.productId },
          data: { quantity: { increment: item.quantity } },
        });
      }
      touched.add(item.productId);
    }
    return touched;
  }

  // ─── Order Number Generator ─────────────────────────────────────────────────

  /**
   * Next order number for today: ORD-YYYYMMDD-NNNN. Based on today's order
   * count, so two checkouts at the same moment can get the same number; the
   * unique index rejects the second and createOrder retries with `offset`.
   */
  /**
   * ORD-YYMMDD-XXXXX: the date in Bangladesh time (an order at 00:30 on
   * 9 December carries 9 December, not the UTC date) and 5 random characters,
   * so numbers cannot be guessed or used to count daily orders. A clash is
   * retried by the caller.
   */
  async generateOrderNumber(_attempt = 0): Promise<string> {
    return `ORD-${dhakaDateStamp(new Date())}-${randomOrderSuffix()}`;
  }

  // ─── Checkout Validation ──────────────────────────────────────────────────────

  async validateCheckout(
    dto: CheckoutDto,
    userId?: string,
    sessionId?: string,
  ): Promise<CheckoutValidation> {
    const errors: string[] = [];
    const isGuest = !userId;

    // Look up cart by userId or sessionId
    const cartWhere: any = userId ? { userId } : sessionId ? { sessionId, userId: null } : null;

    if (!cartWhere) {
      throw new BadRequestException('No cart found. Please add items to your cart first.');
    }

    const cart = await this.prisma.cart.findFirst({
      where: cartWhere,
      include: {
        items: {
          include: {
            product: true,
            variant: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!cart || cart.items.length === 0) {
      throw new BadRequestException('Your cart is empty');
    }

    const itemValidations: ItemValidation[] = [];
    const warnings: string[] = [];

    for (const item of cart.items) {
      const product = item.product;
      const variant = item.variant;

      const inStock = variant
        ? variant.quantity >= item.quantity && variant.isActive
        : product.quantity >= item.quantity;

      const availableStock = variant ? variant.quantity : product.quantity;

      if (!inStock) {
        if (variant) {
          errors.push(
            `variant "${variant.name}" has only ${variant.quantity} in stock (requested ${item.quantity})`,
          );
        } else {
          errors.push(
            `"${product.name}" has only ${product.quantity} in stock (requested ${item.quantity})`,
          );
        }
      }

      if (product.status !== 'ACTIVE') {
        errors.push(`"${product.name}" is no longer available`);
      }

      // Snapshot vs live price comparison. CartItem.price is captured at
      // add-to-cart time; if the admin has since changed Product/Variant
      // price, surface a non-blocking warning so the customer can decide
      // whether to proceed. The cart total stays at the snapshot value.
      const livePrice = Number(variant?.price ?? product.price);
      const snapshotPrice = Number(item.price);
      if (Math.abs(livePrice - snapshotPrice) > 0.005) {
        const label = variant ? `${product.name} (${variant.name})` : product.name;
        warnings.push(
          `The price of ${label} changed since you added it (was ৳${snapshotPrice.toFixed(2)}, now ৳${livePrice.toFixed(2)}).`,
        );
      }

      itemValidations.push({
        productId: product.id,
        variantId: item.variantId || undefined,
        name: variant ? `${product.name} (${variant.name})` : product.name,
        requestedQuantity: item.quantity,
        availableStock,
        unitPrice: snapshotPrice,
        lineTotal: snapshotPrice * item.quantity,
        inStock,
      });
    }

    const subtotal = itemValidations.reduce((sum, v) => sum + v.lineTotal, 0);

    // Address validation: authenticated users use addressId, guests provide inline
    if (isGuest) {
      // The shop must be able to reach a guest to confirm and deliver the
      // order (essential for Cash on Delivery), so name and a valid BD
      // mobile number are required. Email stays optional.
      if (!(dto.guestFullName || dto.shippingFullName)?.trim()) {
        errors.push('Full name is required');
      }
      const phone = (dto.guestPhone || dto.shippingPhone || '').replace(/[\s-]/g, '');
      if (!phone) {
        errors.push('Phone number is required');
      } else if (!BD_MOBILE_REGEX.test(phone)) {
        errors.push('Please enter a valid 11-digit Bangladeshi mobile number (e.g. 017XXXXXXXX)');
      }
      if (!dto.shippingAddressLine1) {
        errors.push('Shipping address is required');
      }
      if (!dto.shippingDivision) {
        errors.push('Shipping division is required');
      }
      if (!dto.shippingDistrict) {
        errors.push('Shipping district is required');
      }
      if (!dto.shippingPostalCode) {
        errors.push('Shipping postal code is required');
      }
    } else if (!dto.addressId) {
      // Signed-in customer typing a new address at checkout.
      if (!dto.shippingFullName?.trim()) {
        errors.push('Recipient name is required');
      }
      const phone = (dto.shippingPhone || '').replace(/[\s-]/g, '');
      if (!phone) {
        errors.push('Phone number is required');
      } else if (!BD_MOBILE_REGEX.test(phone)) {
        errors.push('Please enter a valid 11-digit Bangladeshi mobile number (e.g. 017XXXXXXXX)');
      }
      if (!dto.shippingAddressLine1?.trim()) {
        errors.push('Shipping address is required');
      }
      if (!dto.shippingDistrict) {
        errors.push('Shipping district is required');
      }
      if (!dto.shippingPostalCode?.trim()) {
        errors.push('Shipping postal code is required');
      }
    } else {
      const address = await this.prisma.address.findFirst({
        where: { id: dto.addressId, userId },
      });
      if (!address) {
        errors.push('Shipping address not found or does not belong to you');
      }
    }

    // A typed address must name a real district inside the chosen division.
    if ((isGuest || !dto.addressId) && dto.shippingDistrict) {
      const place = checkDistrictDivision(dto.shippingDistrict, dto.shippingDivision);
      if ('error' in place) {
        errors.push(place.error);
      }
    }

    let discount = 0;

    if (dto.couponCode && isGuest) {
      // Guest orders can't use a coupon: sign in first.
      errors.push(COUPON_SIGN_IN_REQUIRED);
    } else if (dto.couponCode) {
      const coupon = await this.prisma.coupon.findUnique({
        where: { code: dto.couponCode.toUpperCase() },
      });

      if (!coupon) {
        errors.push('Invalid coupon code');
      } else if (!coupon.isActive) {
        errors.push('This coupon is no longer active');
      } else if (coupon.startsAt && new Date(coupon.startsAt) > new Date()) {
        errors.push('This coupon is not active yet');
      } else if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
        errors.push('This coupon has expired');
      } else if (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit) {
        errors.push('This coupon has reached its usage limit');
      } else if (
        coupon.perUserLimit &&
        (await this.countCustomerCouponUses(coupon.code, dto, userId)) >= coupon.perUserLimit
      ) {
        errors.push('You have already used this coupon the maximum number of times');
      } else {
        // A product coupon only discounts its own products in the cart.
        const eligible = couponEligibleAmount(
          coupon,
          cart.items.map((item) => ({
            productId: item.productId,
            categoryId: item.product.categoryId,
            lineTotal: Number(item.price) * item.quantity,
          })),
        );
        // The minimum of a product coupon counts only its own products.
        const minimumError = couponMinimumError(coupon, subtotal, eligible);
        if (isScopedCoupon(coupon) && eligible <= 0) {
          errors.push(COUPON_NOT_FOR_CART);
        } else if (minimumError) {
          errors.push(minimumError);
        } else {
          discount = calculateCouponDiscount(coupon, eligible);
        }
      }
    }

    // Resolve shipping cost via the same calculation the frontend used at
    // the shipping step. The IDs ('standard', 'express') and per-zone rates
    // come from ShippingService — not the shipping_methods admin table,
    // which is currently a separate, unused config surface.
    let shippingCost = 0;
    const shippingMethodId = dto.shippingMethodId || 'standard';
    {
      try {
        // Free delivery is judged on what the customer pays for the goods:
        // the subtotal after any coupon discount (the checkout shows the same).
        const goodsTotal = Math.max(0, subtotal - discount);
        const calc =
          !isGuest && dto.addressId
            ? await this.shippingService.calculateShipping(
                dto.addressId,
                userId,
                goodsTotal,
                sessionId,
              )
            : await this.shippingService.calculateShippingByDivision(
                // Zone is decided by district: a division such as Chattogram
                // also covers districts that ship at the outside rate.
                dto.shippingDistrict || dto.shippingDivision || '',
                { subtotal: goodsTotal, sessionId, userId },
              );

        const chosen = calc.methods.find((m) => m.id === shippingMethodId);
        if (!chosen) {
          errors.push('Selected shipping method is not available');
        } else {
          shippingCost = chosen.cost;
        }
      } catch (err) {
        errors.push(
          err instanceof BadRequestException
            ? err.message
            : 'Could not calculate shipping for the selected address',
        );
      }
    }

    const total = Math.max(0, subtotal - discount + shippingCost);

    if (dto.paymentMethod === PaymentMethod.COD) {
      const codError = await this.checkCodAllowed(total);
      if (codError) {
        errors.push(codError);
      }
    } else {
      const methodError = await this.checkOnlinePaymentAllowed(dto.paymentMethod);
      if (methodError) {
        errors.push(methodError);
      }
    }

    return {
      valid: errors.length === 0,
      items: itemValidations,
      subtotal,
      discount,
      shippingCost,
      total,
      errors,
      warnings,
    };
  }

  /**
   * Enforce the admin's Cash on Delivery rules: PAYMENT.enable_cod, and the
   * order-total limit PAYMENT.max_cod_amount, which applies only while
   * PAYMENT.cod_limit_enabled is on. Returns an error message, or null.
   */
  private async checkCodAllowed(total: number): Promise<string | null> {
    const { payment } = await this.settingsService.getPublicSettings();
    if (!payment.enable_cod) {
      return 'Cash on Delivery is not available right now. Please contact us to place your order.';
    }
    const limit = effectiveCodLimit(payment);
    if (limit > 0 && total > limit) {
      return `Cash on Delivery is available for orders up to ৳${limit.toLocaleString('en-US')}. Please contact us to place this order.`;
    }
    return null;
  }

  /**
   * No online payment is connected yet (card, bKash, Nagad, Rocket): the
   * checkout shows them as "Coming soon" and the API refuses them, so an
   * order is never created that nobody can pay.
   */
  private async checkOnlinePaymentAllowed(_method: PaymentMethod): Promise<string | null> {
    return 'Online payment is coming soon. Please choose Cash on Delivery.';
  }

  /**
   * How many live orders this customer has placed with the coupon. Guests
   * are recognised by phone number and email, so a new email address does
   * not make a single-use coupon reusable.
   */
  private async countCustomerCouponUses(
    code: string,
    dto: CheckoutDto,
    userId?: string,
  ): Promise<number> {
    const who: Prisma.OrderWhereInput[] = [];
    if (userId) {
      who.push({ userId });
    }
    const phone = normalizeBdPhone(dto.guestPhone || dto.shippingPhone);
    if (phone) {
      who.push({ guestPhone: phone }, { shippingAddress: { phone } });
    }
    const email = dto.guestEmail?.trim().toLowerCase();
    if (email) {
      who.push(
        { guestEmail: { equals: email, mode: 'insensitive' } },
        { user: { email: { equals: email, mode: 'insensitive' } } },
      );
    }
    if (who.length === 0) {
      return 0;
    }
    return this.prisma.order.count({
      where: { couponCode: code, status: { not: 'CANCELLED' }, OR: who },
    });
  }

  // ─── Order Creation ───────────────────────────────────────────────────────────

  async createOrder(
    dto: CheckoutDto,
    userId?: string,
    sessionId?: string,
    client: ClientContext = {},
    idempotencyKey: string | null = null,
  ) {
    const isGuest = !userId;
    const validation = await this.validateCheckout(dto, userId, sessionId);

    if (!validation.valid) {
      await this.security.noteFailedCheckout(client);
      throw new BadRequestException({
        message: 'Checkout validation failed',
        errors: validation.errors,
      });
    }

    const cart = await this.prisma.cart.findFirst({
      where: userId ? { userId } : { sessionId, userId: null },
      include: checkoutCartInclude,
    });

    if (!cart || cart.items.length === 0) {
      throw new BadRequestException('Your cart is empty');
    }

    // The cart is read twice: a change made in between (another tab, a script
    // raising the quantity) must not be ordered at the total worked out before it.
    const cartTotal = cart.items.reduce((sum, i) => sum + Number(i.price) * i.quantity, 0);
    if (Math.abs(cartTotal - validation.subtotal) > 0.005) {
      throw new ConflictException('Your cart just changed. Please check it and order again.');
    }

    const typed = isGuest || !dto.addressId;
    const savedAddress = typed
      ? null
      : await this.prisma.address.findFirst({ where: { id: dto.addressId, userId } });
    if (!typed && !savedAddress) {
      throw new NotFoundException('Shipping address not found');
    }
    const account = userId
      ? await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } })
      : null;

    // Limits, blacklist, duplicates, risk and CAPTCHA (Admin > Security).
    const screened = await this.security.screen({
      deliveryPhone: savedAddress?.phone ?? (dto.shippingPhone || dto.guestPhone),
      contactPhone: isGuest ? dto.guestPhone : null,
      email: account?.email ?? dto.guestEmail,
      items: cart.items,
      address: savedAddress ?? {
        addressLine1: dto.shippingAddressLine1,
        area: dto.shippingArea,
        district: dto.shippingDistrict,
      },
      client,
    });

    let placed: Awaited<ReturnType<OrdersService['saveOrder']>>;
    try {
      placed = await this.saveOrder(
        dto,
        { userId, cart, validation, savedAddress },
        { ...screened.assessment, idempotencyKey },
      );
    } catch (error) {
      await screened.release();
      throw error;
    }
    await screened.confirm(placed);
    await this.announceOrder(placed, dto, validation, cart.items.length, userId);

    return screened.warning ? { ...placed, warning: screened.warning } : placed;
  }

  /** Address, order, stock, payment and shipping rows, all or nothing for the order itself. */
  private async saveOrder(
    dto: CheckoutDto,
    {
      userId,
      cart,
      validation,
      savedAddress,
    }: {
      userId?: string;
      cart: CheckoutCart;
      validation: CheckoutValidation;
      savedAddress: Address | null;
    },
    assessment: ScreenedOrder['assessment'],
  ) {
    const isGuest = !userId;
    let address = savedAddress;
    if (!address) {
      // A typed address. Guests' and one-off addresses have no owner, so they
      // never appear in an address book; a signed-in customer who ticked
      // "save this address" keeps it (as default if it is their first).
      const keep = !isGuest && dto.saveAddress === true;
      const place = checkDistrictDivision(dto.shippingDistrict, dto.shippingDivision);
      const isFirst = keep && (await this.prisma.address.count({ where: { userId } })) === 0;
      address = await this.prisma.address.create({
        data: {
          userId: keep ? userId : null,
          fullName: (dto.shippingFullName || dto.guestFullName || 'Guest').trim(),
          phone:
            normalizeBdPhone(dto.shippingPhone || dto.guestPhone) ??
            (dto.shippingPhone || dto.guestPhone || ''),
          addressLine1: (dto.shippingAddressLine1 || '').trim(),
          addressLine2: dto.shippingAddressLine2?.trim() || null,
          city: dto.shippingArea?.trim() || '',
          division: 'error' in place ? dto.shippingDivision || '' : place.division,
          district: 'error' in place ? dto.shippingDistrict || '' : place.district,
          area: dto.shippingArea?.trim() || null,
          postalCode: (dto.shippingPostalCode || '').trim(),
          label: keep ? 'Home' : isGuest ? 'Guest' : 'Checkout',
          isDefault: isFirst,
        },
      });
    }
    const shippingAddressId = address.id;

    const createInTransaction = (number: string) =>
      this.prisma.$transaction(async (tx) => {
        // Claim the cart before anything else. A second submit of the same cart
        // waits on these row locks, then finds nothing left to claim.
        const claimed = await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
        if (claimed.count === 0) {
          throw new ConflictException(
            'This order has already been placed. Please check your orders before trying again.',
          );
        }

        const touchedProductIds = await this.commitOrderStock(
          tx,
          cart.items.map((item) => ({
            productId: item.productId,
            variantId: item.variantId,
            quantity: item.quantity,
            productName: item.product.name,
          })),
        );

        // Stock dropped — recompute Product.status so the storefront stops
        // listing products that just hit zero (auto-flip to OUT_OF_STOCK).
        for (const productId of touchedProductIds) {
          await recomputeProductStatus(tx, productId);
        }

        const createdOrder = await tx.order.create({
          data: {
            orderNumber: number,
            userId: userId || null,
            status: 'PENDING',
            // Stock was just decremented above — record it so the confirmation
            // safety-net doesn't double-decrement, and so cancellation knows
            // there's stock to restore.
            stockCommitted: true,
            subtotal: validation.subtotal,
            discountAmount: validation.discount,
            shippingCost: validation.shippingCost,
            taxAmount: 0,
            totalAmount: validation.total,
            couponCode: dto.couponCode?.toUpperCase() || null,
            shippingAddressId,
            // Guest contact info
            guestEmail: isGuest ? dto.guestEmail : null,
            guestPhone: isGuest
              ? (normalizeBdPhone(dto.guestPhone || dto.shippingPhone) ?? dto.guestPhone)
              : null,
            guestFullName: isGuest ? dto.guestFullName : null,
            items: {
              create: cart.items.map((item) => ({
                productId: item.productId,
                variantId: item.variantId || null,
                productName: item.product.name,
                productSlug: item.product.slug,
                variantName: item.variant?.name ?? null,
                sku: item.variant?.sku ?? item.product.sku,
                // The cart's price snapshot (variant price for a variant),
                // the same price the order total was computed from.
                unitPrice: Number(item.price),
                quantity: item.quantity,
                totalPrice: Number(item.price) * item.quantity,
                productImage: item.product.images?.[0]?.url || null,
              })),
            },
          },
          include: {
            items: true,
          },
        });

        await tx.orderSecurityAssessment.create({
          data: { ...assessment, orderId: createdOrder.id },
        });

        // Persist a Payment row so admin views can read a real
        // method/status pair instead of falling back to 'PENDING' / ''.
        await tx.payment.create({
          data: {
            orderId: createdOrder.id,
            method: this.mapPaymentMethod(dto.paymentMethod),
            status: 'PENDING',
            amount: validation.total,
          },
        });

        // Persist OrderShipping so the admin has a row to attach tracking /
        // carrier info to once the parcel is dispatched. The shippingMethodId
        // FK is nullable because runtime checkout uses hardcoded codes
        // ('standard', 'express') that may not map to a shipping_methods
        // row — we keep the code in methodCode for display.
        {
          const methodCode = dto.shippingMethodId || 'standard';
          const dbMethod = await tx.shippingMethod.findFirst({
            where: { id: methodCode },
            select: { id: true },
          });
          await tx.orderShipping.create({
            data: {
              orderId: createdOrder.id,
              shippingMethodId: dbMethod?.id,
              methodCode,
              cost: validation.shippingCost,
            },
          });
        }

        await tx.cart.update({
          where: { id: cart.id },
          data: { couponCode: null, discount: 0 },
        });

        if (dto.couponCode) {
          // Atomic limit-check + increment: the SQL predicate combines the
          // check with the update so two concurrent orders can't both pass a
          // usageLimit boundary. Prisma's typed updateMany can't compare
          // column-to-column, so drop to $executeRaw. `result` is the number
          // of rows updated — 0 means the coupon hit its limit between
          // validation and commit.
          const code = dto.couponCode.toUpperCase();
          const result = await tx.$executeRaw`
          UPDATE "coupons"
          SET "usageCount" = "usageCount" + 1
          WHERE "code" = ${code}
            AND "isActive" = true
            AND ("usageLimit" IS NULL OR "usageCount" < "usageLimit")
        `;
          if (result === 0) {
            throw new BadRequestException(
              'Coupon usage limit was reached while placing your order. Please remove the coupon and try again.',
            );
          }
        }

        return createdOrder;
      });

    return this.withOrderNumber(createInTransaction);
  }

  /** Runs `create` with a new order number, again with another one if it was taken. */
  private async withOrderNumber<T>(create: (orderNumber: string) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const orderNumber = await this.generateOrderNumber(attempt);
      try {
        return await create(orderNumber);
      } catch (error) {
        if (!isOrderNumberConflict(error) || attempt >= MAX_ORDER_NUMBER_ATTEMPTS - 1) {
          throw error;
        }
        this.logger.warn(`Order number ${orderNumber} was taken; retrying`);
      }
    }
  }

  /**
   * An order staff enter for a customer who ordered on social media, by phone
   * or in person. Prices are the shop's current ones and stock is taken as for
   * a website order. The checkout's order limits and fraud checks don't apply.
   */
  async createManualOrder(dto: ManualOrderDto) {
    const phone = normalizeBdPhone(dto.phone);
    if (!phone) {
      throw new BadRequestException(
        'Please enter a valid 11-digit Bangladeshi mobile number (e.g. 017XXXXXXXX)',
      );
    }
    const place = checkDistrictDivision(dto.district, null);
    if ('error' in place) {
      throw new BadRequestException(place.error);
    }

    const products = await this.prisma.product.findMany({
      where: { id: { in: dto.items.map((i) => i.productId) } },
      select: {
        id: true,
        name: true,
        slug: true,
        sku: true,
        price: true,
        status: true,
        images: {
          where: { variantId: null },
          orderBy: { sortOrder: 'asc' },
          take: 1,
          select: { url: true },
        },
        variants: {
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            sku: true,
            price: true,
            images: { orderBy: { sortOrder: 'asc' }, take: 1, select: { url: true } },
          },
        },
      },
    });
    const lines = dto.items.map(({ productId, variantId, quantity }) => {
      const product = products.find((p) => p.id === productId);
      if (!product || product.status !== 'ACTIVE') {
        throw new BadRequestException(`"${product?.name ?? 'A product'}" is no longer available`);
      }
      const variant = variantId ? product.variants.find((v) => v.id === variantId) : undefined;
      if (!variant && (variantId || product.variants.length > 0)) {
        throw new BadRequestException(`Choose an option for "${product.name}"`);
      }
      const unitPrice = Number(variant?.price ?? product.price);
      return {
        productId,
        variantId: variant?.id ?? null,
        productName: product.name,
        productSlug: product.slug,
        variantName: variant?.name ?? null,
        sku: variant?.sku ?? product.sku,
        unitPrice,
        quantity,
        totalPrice: roundMoney(unitPrice * quantity),
        productImage: variant?.images[0]?.url ?? product.images[0]?.url ?? null,
      };
    });

    const subtotal = roundMoney(lines.reduce((sum, l) => sum + l.totalPrice, 0));
    const discount = dto.discount ?? 0;
    if (discount > subtotal) {
      throw new BadRequestException('The discount cannot be more than the products cost');
    }
    // Free delivery is judged on the goods after the discount, as at checkout.
    const shippingCost =
      dto.shippingCost ??
      (
        await this.shippingService.calculateShippingByDivision(place.district, {
          subtotal: subtotal - discount,
        })
      ).methods[0]?.cost ??
      0;
    const total = roundMoney(subtotal - discount + shippingCost);
    if (Math.abs(total - dto.expectedTotal) > 0.005) {
      throw new ConflictException(
        `The total is now ৳${total.toFixed(2)} because a price changed. Add the products again and check it with the customer.`,
      );
    }

    const order = await this.withOrderNumber((orderNumber) =>
      this.prisma.$transaction(async (tx) => {
        const touchedProductIds = await this.commitOrderStock(tx, lines);
        for (const productId of touchedProductIds) {
          await recomputeProductStatus(tx, productId);
        }
        return tx.order.create({
          data: {
            orderNumber,
            source: dto.source,
            status: 'PENDING',
            stockCommitted: true,
            subtotal,
            discountAmount: discount,
            shippingCost,
            totalAmount: total,
            guestFullName: dto.customerName,
            guestPhone: phone,
            guestEmail: dto.email ?? null,
            notes: dto.note ?? null,
            shippingAddress: {
              create: {
                label: 'Guest',
                fullName: dto.customerName,
                phone,
                addressLine1: dto.address,
                city: dto.area ?? '',
                area: dto.area ?? null,
                district: place.district,
                division: place.division,
                postalCode: dto.postalCode ?? '',
              },
            },
            items: { create: lines },
            payments: {
              create: {
                method: 'CASH_ON_DELIVERY',
                amount: total,
                status: dto.paid ? 'PAID' : 'PENDING',
                paidAt: dto.paid ? new Date() : null,
              },
            },
            shipping: { create: { methodCode: 'standard', cost: shippingCost } },
          },
          include: { items: true },
        });
      }),
    );

    await this.announceOrder(
      order,
      {
        guestEmail: dto.email,
        guestFullName: dto.customerName,
        paymentMethod: PaymentMethod.COD,
      },
      { subtotal, shippingCost, discount, total },
      lines.length,
    );
    return { id: order.id, orderNumber: order.orderNumber, source: order.source };
  }

  /** Admin alert and the customer's confirmation email. */
  private async announceOrder(
    order: Awaited<ReturnType<OrdersService['saveOrder']>>,
    dto: Pick<CheckoutDto, 'guestEmail' | 'guestFullName' | 'paymentMethod'>,
    validation: Pick<CheckoutValidation, 'subtotal' | 'shippingCost' | 'discount' | 'total'>,
    lineCount: number,
    userId?: string,
  ): Promise<void> {
    const isGuest = !userId;
    const { orderNumber } = order;
    this.logger.log(
      `Order ${orderNumber} created for ${isGuest ? `guest (${dto.guestEmail})` : `user ${userId}`} — ${lineCount} items, total ৳${validation.total}`,
    );

    // Send order confirmation email
    let customerEmail: string;
    let customerName: string;

    if (!isGuest && userId) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, firstName: true, lastName: true },
      });
      customerEmail = user?.email ?? '';
      customerName = user ? `${user.firstName} ${user.lastName}` : 'Customer';
    } else {
      customerEmail = dto.guestEmail ?? '';
      customerName = dto.guestFullName ?? 'Guest';
    }

    // Tell the admin panel at once (live alert + bell), for every order:
    // the confirmation email below only goes out when there is an address.
    this.eventEmitter.emit(ORDER_PLACED, {
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerName,
      itemCount: order.items.reduce((n, item) => n + item.quantity, 0),
      total: Number(validation.total),
      paymentMethod: dto.paymentMethod ?? null,
    } satisfies OrderPlacedEvent);

    if (customerEmail) {
      // FRONTEND_URL is the public URL customers see in emails.
      // WEB_URL is internal docker DNS for the revalidate hook only —
      // it'd render as http://web:3000 in a customer inbox, which is
      // unreachable outside the docker network.
      const publicUrl = this.configService.get<string>(
        'FRONTEND_URL',
        this.configService.get<string>('WEB_URL', 'http://localhost:3000'),
      );
      const trackingUrl = customerOrderUrl(publicUrl, {
        orderNumber,
        registered: !isGuest,
        email: customerEmail,
      });

      this.eventEmitter.emit('order.confirmed', {
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerEmail,
        customerName,
        items: order.items.map((item) => ({
          name: item.productName,
          quantity: item.quantity,
          price: Number(item.unitPrice),
        })),
        subtotal: validation.subtotal,
        shipping: validation.shippingCost,
        discount: validation.discount > 0 ? validation.discount : undefined,
        total: validation.total,
        trackingUrl,
        locale: 'en' as const,
      });
    }
  }

  // ─── Order Queries ────────────────────────────────────────────────────────────

  async findUserOrders(userId: string, options: PaginationOptions) {
    const { page, limit } = options;
    const skip = (page - 1) * limit;
    // The status tabs on the customer's order list send ?status=; it used to
    // be ignored, so every tab listed every order.
    const status = (Object.values(OrderStatus) as string[]).includes(options.status ?? '')
      ? (options.status as OrderStatus)
      : undefined;
    const where = { userId, ...(status ? { status } : {}) };

    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: {
          items: {
            select: {
              id: true,
              productName: true,
              quantity: true,
              unitPrice: true,
              totalPrice: true,
              productImage: true,
            },
          },
          _count: { select: { items: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.order.count({ where }),
    ]);

    return {
      data: orders,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOrderByNumber(orderNumber: string, userId?: string) {
    // Tolerate "#ORD-..." pastes from emails / receipts.
    const cleaned = orderNumber.trim().replace(/^#+/, '').toUpperCase();

    const order = await this.prisma.order.findUnique({
      where: { orderNumber: cleaned },
      include: {
        items: true,
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
          },
        },
        shippingAddress: true,
        payments: {
          select: { method: true, status: true },
          orderBy: { createdAt: 'desc' as const },
          take: 1,
        },
        shipping: {
          select: { trackingNumber: true, carrier: true, shippedAt: true, deliveredAt: true },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (userId && order.userId !== userId) {
      throw new NotFoundException('Order not found');
    }

    // Orders have no payment column; surface the latest payment's method and
    // status at the top level so clients need not dig into payments[].
    return {
      ...order,
      paymentMethod: order.payments[0]?.method ?? null,
      paymentStatus: order.payments[0]?.status ?? null,
    };
  }

  async findAllOrders(
    options: PaginationOptions & {
      status?: string;
      source?: string;
      paymentStatus?: string;
      search?: string;
      dateFrom?: string;
      dateTo?: string;
      minAmount?: number;
      maxAmount?: number;
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
    },
  ) {
    const {
      page,
      limit,
      status,
      paymentStatus,
      search,
      dateFrom,
      dateTo,
      minAmount,
      maxAmount,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = options;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (status) {
      where.status = status;
    }
    where.source = orderSource(options.source);

    // Date range — inclusive on both ends; `dateTo` is interpreted as
    // end-of-day so that "to: 2026-05-21" still matches orders placed
    // later that same day.
    if (dateFrom || dateTo) {
      const createdAt: { gte?: Date; lte?: Date } = {};
      if (dateFrom) {
        createdAt.gte = new Date(dateFrom);
      }
      if (dateTo) {
        const end = new Date(dateTo);
        end.setHours(23, 59, 59, 999);
        createdAt.lte = end;
      }
      where.createdAt = createdAt;
    }

    if (minAmount !== undefined || maxAmount !== undefined) {
      const totalAmount: { gte?: number; lte?: number } = {};
      if (minAmount !== undefined) {
        totalAmount.gte = minAmount;
      }
      if (maxAmount !== undefined) {
        totalAmount.lte = maxAmount;
      }
      where.totalAmount = totalAmount;
    }

    if (search?.trim()) {
      const term = search.trim();
      // Tokenize on whitespace so a query like "rizwan suvo" matches a
      // user with firstName=rizwan AND lastName=suvo — each token can hit
      // a different searchable field, and AND'ing the per-token OR
      // clauses ensures all tokens must match the same row.
      const tokens = term.split(/\s+/).filter(Boolean);
      const tokenClauses = tokens.map((rawToken) => {
        const tokenStripped = rawToken.replace(/^#/, '');
        return {
          OR: [
            { orderNumber: { contains: tokenStripped, mode: 'insensitive' as const } },
            { guestEmail: { contains: rawToken, mode: 'insensitive' as const } },
            { guestFullName: { contains: rawToken, mode: 'insensitive' as const } },
            { guestPhone: { contains: rawToken, mode: 'insensitive' as const } },
            { shippingAddress: { phone: { contains: rawToken } } },
            { user: { email: { contains: rawToken, mode: 'insensitive' as const } } },
            { user: { firstName: { contains: rawToken, mode: 'insensitive' as const } } },
            { user: { lastName: { contains: rawToken, mode: 'insensitive' as const } } },
            { user: { phone: { contains: rawToken, mode: 'insensitive' as const } } },
          ],
        };
      });
      where.AND = tokenClauses;
    }

    // Payment status lives on the related Payment rows. Match the latest
    // payment by filtering the relation — orders without any payment
    // record are excluded when paymentStatus is set.
    if (paymentStatus) {
      where.payments = { some: { status: paymentStatus } };
    }

    // Only allow whitelisted sort columns so a malformed query can't
    // crash Prisma or be used to probe arbitrary fields.
    const allowedSortBy = new Set([
      'createdAt',
      'updatedAt',
      'totalAmount',
      'orderNumber',
      'status',
    ]);
    const orderBy: Record<string, 'asc' | 'desc'> = {
      [allowedSortBy.has(sortBy) ? sortBy : 'createdAt']: sortOrder === 'asc' ? 'asc' : 'desc',
    };

    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: {
          items: {
            select: {
              id: true,
              productName: true,
              quantity: true,
              unitPrice: true,
              totalPrice: true,
            },
          },
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              phone: true,
              avatar: true,
            },
          },
          payments: {
            select: { method: true, status: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          shipping: {
            select: {
              shippingMethod: { select: { name: true } },
            },
          },
          shippingAddress: { select: { phone: true } },
          _count: { select: { items: true } },
        },
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.order.count({ where }),
    ]);

    return {
      orders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        source: o.source,
        status: o.status,
        totalAmount: Number(o.totalAmount),
        subtotal: Number(o.subtotal),
        shippingCost: Number(o.shippingCost),
        discountAmount: Number(o.discountAmount),
        customer: o.user
          ? {
              name: `${o.user.firstName ?? ''} ${o.user.lastName ?? ''}`.trim() || 'Unknown',
              email: o.user.email,
              phone: o.user.phone ?? '',
              avatar: o.user.avatar,
            }
          : {
              name: (o as any).guestFullName || 'Guest',
              email: (o as any).guestEmail || '',
              phone: (o as any).guestPhone || '',
            },
        // The number the parcel goes to; courier history is looked up by it.
        deliveryPhone: o.shippingAddress?.phone || o.guestPhone || o.user?.phone || '',
        items: o._count.items,
        paymentStatus: o.payments[0]?.status ?? 'PENDING',
        paymentMethod: o.payments[0]?.method ?? '',
        shippingMethod: o.shipping?.shippingMethod?.name ?? '',
        notes: o.notes,
        cancellationReason: o.cancellationReason,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Build a CSV export of admin orders matching the supplied filters.
   * Filters mirror the list view (`status`, `paymentStatus`,
   * `dateFrom`/`dateTo`) but no pagination — capped at 50 000 rows so
   * a runaway query can't OOM the API.
   */
  async exportOrdersCsv(filters: {
    status?: string;
    source?: string;
    paymentStatus?: string;
    dateFrom?: string;
    dateTo?: string;
    ids?: string[];
  }): Promise<string> {
    const where: Record<string, unknown> = {};

    if (filters.status) {
      where.status = filters.status;
    }
    where.source = orderSource(filters.source);

    // When a specific id list is passed, restrict to those — useful for
    // the "Export Selected" bulk action on the admin list view.
    if (filters.ids && filters.ids.length > 0) {
      where.id = { in: filters.ids };
    }

    const createdAt: { gte?: Date; lte?: Date } = {};
    if (filters.dateFrom) {
      createdAt.gte = new Date(filters.dateFrom);
    }
    if (filters.dateTo) {
      // Treat dateTo as inclusive end-of-day.
      const end = new Date(filters.dateTo);
      end.setHours(23, 59, 59, 999);
      createdAt.lte = end;
    }
    if (createdAt.gte || createdAt.lte) {
      where.createdAt = createdAt;
    }

    const orders = await this.prisma.order.findMany({
      where,
      include: {
        user: { select: { email: true, firstName: true, lastName: true, phone: true } },
        payments: {
          select: { method: true, status: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        _count: { select: { items: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50000,
    });

    // paymentStatus lives on the latest payment row, not the order — filter
    // here in JS since it's not on the order itself.
    const filtered = filters.paymentStatus
      ? orders.filter((o) => (o.payments[0]?.status ?? 'PENDING') === filters.paymentStatus)
      : orders;

    const escape = (v: unknown): string => {
      const s = v === null || v === undefined ? '' : String(v);
      if (/[",\r\n]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const header = [
      'Order Number',
      'Created At',
      'Status',
      'Payment Status',
      'Payment Method',
      'Subtotal',
      'Shipping Cost',
      'Discount',
      'Total',
      'Customer Name',
      'Customer Email',
      'Customer Phone',
      'Item Count',
      'Source',
    ];

    const rows = filtered.map((o) => {
      const guestName = (o as { guestFullName?: string | null }).guestFullName;
      const guestEmail = (o as { guestEmail?: string | null }).guestEmail;
      const guestPhone = (o as { guestPhone?: string | null }).guestPhone;
      const customerName = o.user
        ? `${o.user.firstName ?? ''} ${o.user.lastName ?? ''}`.trim() || 'Unknown'
        : guestName || 'Guest';
      const customerEmail = o.user?.email ?? guestEmail ?? '';
      const customerPhone = o.user?.phone ?? guestPhone ?? '';

      return [
        o.orderNumber,
        o.createdAt.toISOString(),
        o.status,
        o.payments[0]?.status ?? 'PENDING',
        o.payments[0]?.method ?? '',
        Number(o.subtotal).toFixed(2),
        Number(o.shippingCost).toFixed(2),
        Number(o.discountAmount).toFixed(2),
        Number(o.totalAmount).toFixed(2),
        customerName,
        customerEmail,
        customerPhone,
        o._count.items,
        o.source,
      ]
        .map(escape)
        .join(',');
    });

    return [header.map(escape).join(','), ...rows].join('\r\n') + '\r\n';
  }

  async findOrderById(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          select: {
            id: true,
            productId: true,
            productName: true,
            productImage: true,
            variantName: true,
            sku: true,
            quantity: true,
            unitPrice: true,
            totalPrice: true,
          },
        },
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
            avatar: true,
            _count: { select: { orders: true } },
          },
        },
        payments: {
          select: {
            method: true,
            status: true,
            transactionId: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        shipping: {
          select: {
            trackingNumber: true,
            carrier: true,
            shippingMethod: { select: { name: true } },
          },
        },
        shippingAddress: true,
        billingAddress: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const payment = order.payments[0];

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      source: order.source,
      status: order.status,
      paymentStatus: payment?.status ?? 'PENDING',
      paymentMethod: payment?.method ?? '',
      transactionId: payment?.transactionId ?? null,
      customer: order.user
        ? {
            id: order.user.id,
            name: `${order.user.firstName ?? ''} ${order.user.lastName ?? ''}`.trim() || 'Unknown',
            email: order.user.email,
            phone: order.user.phone ?? '',
            avatar: order.user.avatar,
            totalOrders: order.user._count.orders,
          }
        : {
            id: null,
            name: (order as any).guestFullName || 'Guest',
            email: (order as any).guestEmail || '',
            phone: (order as any).guestPhone || '',
            totalOrders: 0,
          },
      shippingAddress: order.shippingAddress
        ? {
            name: order.shippingAddress.fullName,
            phone: order.shippingAddress.phone,
            address: [order.shippingAddress.addressLine1, order.shippingAddress.addressLine2]
              .filter(Boolean)
              .join(', '),
            city: order.shippingAddress.district,
            area: order.shippingAddress.area ?? order.shippingAddress.division,
            postalCode: order.shippingAddress.postalCode,
          }
        : null,
      billingAddress: order.billingAddress
        ? {
            name: order.billingAddress.fullName,
            phone: order.billingAddress.phone,
            address: [order.billingAddress.addressLine1, order.billingAddress.addressLine2]
              .filter(Boolean)
              .join(', '),
            city: order.billingAddress.district,
            area: order.billingAddress.area ?? order.billingAddress.division,
            postalCode: order.billingAddress.postalCode,
          }
        : null,
      items: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        image: item.productImage ?? null,
        variant: item.variantName ?? null,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        totalPrice: Number(item.totalPrice),
      })),
      subtotal: Number(order.subtotal),
      shippingCost: Number(order.shippingCost),
      tax: Number(order.taxAmount),
      discount: Number(order.discountAmount),
      couponCode: order.couponCode,
      totalAmount: Number(order.totalAmount),
      shippingMethod: order.shipping?.shippingMethod?.name ?? '',
      trackingNumber: order.shipping?.trackingNumber ?? null,
      carrier: order.shipping?.carrier ?? null,
      notes: order.notes,
      timeline: [],
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  // ─── Guest Order Lookup ───────────────────────────────────────────────────────

  /**
   * Look up a guest order by order number + email verification.
   */
  async findGuestOrder(orderNumber: string, contact: { phone?: string; email?: string } = {}) {
    if (!orderNumber) {
      throw new BadRequestException('Order number is required');
    }
    const phone = normalizeBdPhone(contact.phone);
    const email = contact.email?.trim().toLowerCase() || null;
    if (!phone && !email) {
      throw new BadRequestException('Enter the phone number or email used for the order');
    }
    // One answer for "no such order" and "details do not match", so the
    // tracker cannot be used to discover which order numbers exist.
    const notFound = () =>
      new NotFoundException(
        'No order matches these details. Check the order number and the phone number or email.',
      );

    // Accept "#ORD-...", " ORD-... ", or "ord-..." — confirmation pages and
    // emails sometimes show the # prefix and customers paste it back in.
    const cleaned = orderNumber.trim().replace(/^#+/, '').toUpperCase();

    // The order number alone is not enough: the customer must also give the
    // phone or email on the order (guests may not have an email, so either
    // works). The response is minimal: nothing the tracker does not display.
    const order = await this.prisma.order.findUnique({
      where: { orderNumber: cleaned },
      include: {
        user: { select: { email: true, phone: true } },
        shippingAddress: { select: { phone: true } },
        items: {
          select: {
            id: true,
            productName: true,
            productImage: true,
            quantity: true,
            unitPrice: true,
          },
        },
        payments: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { method: true },
        },
      },
    });

    if (!order) {
      throw notFound();
    }
    const phones = [order.guestPhone, order.shippingAddress?.phone, order.user?.phone].map((p) =>
      normalizeBdPhone(p),
    );
    const emails = [order.guestEmail, order.user?.email].map((e) => e?.trim().toLowerCase());
    const matches = (phone && phones.includes(phone)) || (email && emails.includes(email));
    if (!matches) {
      throw notFound();
    }

    const payment = order.payments[0];

    return {
      orderNumber: order.orderNumber,
      status: order.status,
      createdAt: order.createdAt,
      paymentMethod: payment?.method ?? null,
      subtotal: Number(order.subtotal),
      shippingCost: Number(order.shippingCost),
      discount: Number(order.discountAmount),
      total: Number(order.totalAmount),
      items: order.items.map((item) => ({
        id: item.id,
        productName: item.productName,
        image: item.productImage ?? null,
        quantity: item.quantity,
        price: Number(item.unitPrice),
      })),
    };
  }

  // ─── Order Status Update ──────────────────────────────────────────────────────

  /**
   * Update an order's status with transition validation.
   */
  async updateStatus(orderId: string, dto: UpdateOrderStatusDto) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      throw new NotFoundException(`Order not found`);
    }

    const allowedTransitions = ORDER_STATUS_TRANSITIONS[order.status] || [];

    if (!allowedTransitions.includes(dto.status)) {
      throw new BadRequestException(
        `Cannot transition order from "${order.status}" to "${dto.status}". ` +
          `Allowed transitions: ${allowedTransitions.length > 0 ? allowedTransitions.join(', ') : 'none (terminal state)'}`,
      );
    }

    const updateData: {
      status: OrderStatus;
      deliveredAt?: Date;
      cancelledAt?: Date;
      notes?: string;
      stockCommitted?: boolean;
    } = {
      status: dto.status,
    };

    // Order schema only carries deliveredAt and cancelledAt timestamps —
    // CONFIRMED / PROCESSING / SHIPPED transitions update the status
    // column without a dedicated stamp.
    if (dto.status === OrderStatus.DELIVERED) {
      updateData.deliveredAt = new Date();
    } else if (dto.status === OrderStatus.CANCELLED) {
      updateData.cancelledAt = new Date();
    }

    if (dto.note) {
      // Append a timestamped status note to the Order.notes field —
      // the schema's general-purpose place for free-text remarks.
      const stamp = new Date().toISOString();
      const prefix = order.notes ? `${order.notes}\n` : '';
      updateData.notes = `${prefix}[${stamp}] ${dto.status}: ${dto.note}`;
    }

    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      // Claim the change: only one request can move the order away from the
      // status read above. A second, simultaneous one (double click, two
      // admins) waits on the row lock, then matches nothing, so stock is
      // never taken or put back twice.
      const claimed = await tx.order.updateMany({
        where: { id: orderId, status: order.status },
        data: { status: dto.status },
      });
      if (claimed.count === 0) {
        throw new ConflictException(
          'This order was just updated by someone else. Reload the page and try again.',
        );
      }

      // Safety-net stock decrement: if this is the PENDING → CONFIRMED
      // transition and the order was created before the placement-time
      // decrement was wired up (or that decrement never ran for any other
      // reason), commit the stock now. The stockCommitted flag is the
      // idempotency guard — orders that already decremented at placement
      // skip this branch entirely.
      if (
        order.status === OrderStatus.PENDING &&
        dto.status === OrderStatus.CONFIRMED &&
        !order.stockCommitted
      ) {
        const items = await tx.orderItem.findMany({
          where: { orderId },
          select: {
            productId: true,
            variantId: true,
            quantity: true,
            productName: true,
          },
        });
        const touchedProductIds = await this.commitOrderStock(tx, items);
        for (const productId of touchedProductIds) {
          await recomputeProductStatus(tx, productId);
        }
        updateData.stockCommitted = true;
        this.logger.log(
          `Order ${order.orderNumber}: safety-net stock decrement fired at PENDING→CONFIRMED (legacy order or placement-decrement missed).`,
        );
      }

      // A returned order's items are back on the shelf. stockCommitted is
      // cleared so the stock can never be restored twice.
      if (dto.status === OrderStatus.RETURNED && order.stockCommitted) {
        const items = await tx.orderItem.findMany({
          where: { orderId },
          select: { productId: true, variantId: true, quantity: true },
        });
        const touchedProductIds = await this.restoreOrderStock(tx, items);
        for (const productId of touchedProductIds) {
          await recomputeProductStatus(tx, productId);
        }
        updateData.stockCommitted = false;
        this.logger.log(
          `Order ${order.orderNumber}: stock restored on return (${items.length} items).`,
        );
      }

      const next = await tx.order.update({
        where: { id: orderId },
        data: updateData,
        include: { items: true },
      });

      // Record courier details and ship / delivery times on the order's
      // shipping row, which the admin and customer order pages read.
      if (dto.status === OrderStatus.SHIPPED) {
        const tracking = {
          shippedAt: new Date(),
          ...(dto.trackingNumber?.trim() ? { trackingNumber: dto.trackingNumber.trim() } : {}),
          ...(dto.carrier?.trim() ? { carrier: dto.carrier.trim() } : {}),
        };
        await tx.orderShipping.upsert({
          where: { orderId },
          update: tracking,
          create: { orderId, cost: next.shippingCost, ...tracking },
        });
      } else if (dto.status === OrderStatus.DELIVERED) {
        await tx.orderShipping.updateMany({
          where: { orderId },
          data: { deliveredAt: new Date() },
        });
      }

      // When the order completes, also mark the latest Payment row as
      // PAID so the admin list reflects post-delivery payment state.
      if (dto.status === OrderStatus.DELIVERED) {
        const latestPayment = await tx.payment.findFirst({
          where: { orderId },
          orderBy: { createdAt: 'desc' },
        });
        if (latestPayment && latestPayment.status !== 'PAID') {
          await tx.payment.update({
            where: { id: latestPayment.id },
            data: { status: 'PAID', paidAt: new Date() },
          });
        }
      }

      // Cash collected on delivery goes back to the customer on a return:
      // record it as refunded so sales figures stop counting it. Only a
      // status change; no payment provider is called.
      if (dto.status === OrderStatus.RETURNED) {
        const latestPayment = await tx.payment.findFirst({
          where: { orderId },
          orderBy: { createdAt: 'desc' },
        });
        if (
          latestPayment &&
          latestPayment.method === 'CASH_ON_DELIVERY' &&
          latestPayment.status === 'PAID'
        ) {
          await tx.payment.update({
            where: { id: latestPayment.id },
            data: { status: 'REFUNDED', refundedAt: new Date() },
          });
        }
      }

      return next;
    });

    this.logger.log(`Order ${order.orderNumber} status updated: ${order.status} → ${dto.status}`);

    // Default to notifying the customer on every status change. Admins can
    // explicitly suppress with `notifyCustomer: false` (e.g. backfills,
    // internal corrections that don't need an email blast).
    if (dto.notifyCustomer !== false) {
      await this.deliverStatusChangeEmail(orderId, dto.status, dto.note);
    }

    return updatedOrder;
  }

  // Send a customer-facing email announcing the new order status. Errors are
  // logged but never thrown — a transient SMTP issue must not roll back the
  // status update that already committed to the database.
  private async deliverStatusChangeEmail(
    orderId: string,
    status: OrderStatus,
    note: string | undefined,
  ): Promise<void> {
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: {
          orderNumber: true,
          guestEmail: true,
          guestFullName: true,
          user: { select: { email: true, firstName: true, lastName: true } },
        },
      });

      if (!order) {
        this.logger.warn(`Status email skipped: order ${orderId} not found`);
        return;
      }

      const recipient = order.user?.email ?? order.guestEmail;
      if (!recipient) {
        this.logger.warn(
          `Status email skipped for order ${order.orderNumber}: no email on user or guest`,
        );
        return;
      }

      const fullName = order.user
        ? `${order.user.firstName} ${order.user.lastName}`.trim()
        : (order.guestFullName ?? 'Customer');

      // Customer-facing email link — use FRONTEND_URL (public), not WEB_URL
      // which is internal docker DNS.
      const publicUrl = this.configService.get<string>(
        'FRONTEND_URL',
        this.configService.get<string>('WEB_URL', 'http://localhost:3000'),
      );
      const orderUrl = customerOrderUrl(publicUrl, {
        orderNumber: order.orderNumber,
        registered: Boolean(order.user),
        email: recipient,
      });

      await this.emailService.sendEmail({
        to: recipient,
        subject: `Order ${order.orderNumber} — ${status}`,
        template: 'order-status',
        context: {
          customerName: fullName || 'Customer',
          orderNumber: order.orderNumber,
          status,
          note: note ?? '',
          orderUrl,
        },
      });

      this.logger.log(
        `Status email sent for order ${order.orderNumber} → ${status} → ${recipient}`,
      );
    } catch (error) {
      const err = error as Error & { code?: string };
      this.logger.error(
        `Failed to send status email for order ${orderId}: ${err.message} (code=${err.code ?? 'n/a'})`,
        err.stack,
      );
    }
  }

  /**
   * Translate the narrow checkout PaymentMethod enum (CARD/COD/BKASH)
   * into the wider DB enum the Payment row stores. Adding new options
   * means extending both the DTO and this map.
   */
  private mapPaymentMethod(method: PaymentMethod): 'CREDIT_CARD' | 'CASH_ON_DELIVERY' | 'BKASH' {
    switch (method) {
      case PaymentMethod.CARD:
        return 'CREDIT_CARD';
      case PaymentMethod.COD:
        return 'CASH_ON_DELIVERY';
      case PaymentMethod.BKASH:
        return 'BKASH';
      default:
        return 'CASH_ON_DELIVERY';
    }
  }

  // ─── Order Cancellation ───────────────────────────────────────────────────────

  /**
   * Cancel an order (customer-initiated).
   *
   * Validates that the order belongs to the user and is in a cancellable
   * status (PENDING or CONFIRMED). Restores inventory for all items and
   * initiates a refund if payment was already processed.
   *
   * @param orderId - The order ID to cancel
   * @param userId - The authenticated user's ID
   * @param reason - Optional cancellation reason
   * @returns The cancelled order
   */
  async cancelOrder(orderId: string, userId: string, reason?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.userId !== userId) {
      throw new NotFoundException('Order not found');
    }

    if (!CUSTOMER_CANCELLABLE_STATUSES.includes(order.status as OrderStatus)) {
      throw new BadRequestException(
        `Order cannot be cancelled. Current status: ${order.status}. ` +
          `Cancellation is only allowed for orders in ${CUSTOMER_CANCELLABLE_STATUSES.join(' or ')} status.`,
      );
    }

    return this.executeCancellation(order, reason, 'customer');
  }

  /**
   * Cancel an order (admin-initiated).
   *
   * Admins can cancel orders in PENDING, CONFIRMED, or PROCESSING status.
   * Restores inventory and initiates refund if needed.
   *
   * @param orderId - The order ID to cancel
   * @param reason - Optional cancellation reason
   * @returns The cancelled order
   */
  async adminCancelOrder(orderId: string, reason?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (!ADMIN_CANCELLABLE_STATUSES.includes(order.status as OrderStatus)) {
      throw new BadRequestException(
        `Order cannot be cancelled. Current status: ${order.status}. ` +
          `Admin cancellation is allowed for: ${ADMIN_CANCELLABLE_STATUSES.join(', ')}`,
      );
    }

    return this.executeCancellation(order, reason, 'admin');
  }

  /**
   * Execute the cancellation: restore inventory, update status, initiate refund.
   */
  private async executeCancellation(
    order: any,
    reason: string | undefined,
    cancelledBy: 'customer' | 'admin',
  ) {
    const cancelledOrder = await this.prisma.$transaction(async (tx) => {
      // 1. Restore inventory — but only if this order actually had its
      //    stock decremented. Legacy orders or never-confirmed orders that
      //    pre-date the stockCommitted flag have it false and must NOT
      //    receive a phantom restore (would create stock from nothing).
      if (order.stockCommitted) {
        const touchedProductIds = await this.restoreOrderStock(tx, order.items);

        // Stock came back — flip status from OUT_OF_STOCK to ACTIVE if needed.
        for (const productId of touchedProductIds) {
          await recomputeProductStatus(tx, productId);
        }
        this.logger.log(
          `Order ${order.orderNumber}: stock restored on cancel (${order.items.length} items).`,
        );
      } else {
        this.logger.log(
          `Order ${order.orderNumber}: skipping stock restore on cancel — stockCommitted=false (never decremented).`,
        );
      }

      // 2. Restore coupon usage count if a coupon was applied
      if (order.couponCode) {
        await tx.coupon.update({
          where: { code: order.couponCode },
          data: { usageCount: { decrement: 1 } },
        });
      }

      // 3. Latest payment status drives whether we need a refund
      const latestPayment = await tx.payment.findFirst({
        where: { orderId: order.id },
        orderBy: { createdAt: 'desc' },
      });
      const needsRefund = latestPayment?.status === 'PAID';

      // 4. Update the order status — append a free-text cancellation
      //    note to Order.notes (Order has no statusNote / paymentStatus columns).
      const cancellationNote = reason
        ? `Cancelled by ${cancelledBy}: ${reason}`
        : `Cancelled by ${cancelledBy}`;
      const updated = await tx.order.update({
        where: { id: order.id },
        data: {
          status: OrderStatus.CANCELLED,
          cancelledAt: new Date(),
          notes: order.notes ? `${order.notes}\n${cancellationNote}` : cancellationNote,
          // If we restored stock above, the order no longer owns those
          // units. Flip the flag so a future re-cancel attempt (or audit)
          // doesn't try to restore them a second time.
          ...(order.stockCommitted ? { stockCommitted: false } : {}),
        },
        include: { items: true },
      });

      // 5. Reflect the cancellation on the Payment row for admin views.
      //    Already-PAID payments stay PAID until admin issues an
      //    explicit refund (which flips them to REFUNDED) — there is
      //    no REFUND_PENDING status in the schema.
      //
      //    Stripe PENDING payments are left alone: the webhook may still
      //    arrive and flip them to COMPLETED, and we want the refund flow
      //    to remain available. COD / manual PENDING payments are safe
      //    to mark CANCELLED here since no async confirmation is pending.
      if (latestPayment && !needsRefund) {
        const isStripePending =
          latestPayment.method === 'STRIPE' && latestPayment.status === 'PENDING';
        if (!isStripePending) {
          await tx.payment.update({
            where: { id: latestPayment.id },
            data: { status: 'CANCELLED' },
          });
        }
      }

      return updated;
    });

    this.logger.log(
      `Order ${order.orderNumber} cancelled by ${cancelledBy}. ` +
        `${order.items.length} items restored to inventory.`,
    );

    return cancelledOrder;
  }
}
