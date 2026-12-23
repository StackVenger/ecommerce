import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { Coupon } from '@prisma/client';

import {
  type CouponLine,
  COUPON_SIGN_IN_REQUIRED,
  calculateCouponDiscount,
  couponEligibleAmount,
  couponMinimumError,
  couponProductsMessage,
  isScopedCoupon,
} from '../coupons/coupon-discount';
import { PrismaService } from '../prisma/prisma.service';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { ApplyCouponDto } from './dto/apply-coupon.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';

/**
 * Cart summary with calculated totals.
 */
export interface CartSummary {
  id: string;
  userId: string | null;
  sessionId: string | null;
  items: CartItemWithProduct[];
  subtotal: number;
  discount: number;
  total: number;
  itemCount: number;
  couponCode: string | null;
  /**
   * Why the cart's coupon gives no discount now (its product was removed, it
   * expired…). Null when it works or there is none. The code is kept, so the
   * discount returns by itself once the reason is gone.
   */
  couponMessage: string | null;
  /**
   * Items the server silently removed during this load because the product
   * was archived or the variant deactivated. Empty when nothing changed.
   */
  removedItems: { name: string; reason: 'archived' | 'variant_inactive' }[];
  createdAt: Date;
  updatedAt: Date;
}

export interface CartItemVariantSummary {
  id: string;
  name: string;
  sku: string;
  price: number;
  quantity: number;
  isActive: boolean;
  options: Record<string, string>;
}

export interface CartItemWithProduct {
  id: string;
  productId: string;
  variantId: string | null;
  quantity: number;
  price: number;
  lineTotal: number;
  product: {
    id: string;
    name: string;
    slug: string;
    price: number;
    compareAtPrice: number | null;
    sku: string;
    quantity: number;
    stock: number;
    images: any[];
    status: string;
  };
  variant: CartItemVariantSummary | null;
}

/**
 * Shopping cart service.
 *
 * Handles cart lifecycle management for both authenticated users and
 * anonymous guests. Guest carts are identified by a session ID and
 * can be merged into a user cart upon authentication.
 */
@Injectable()
export class CartService {
  private readonly logger = new Logger(CartService.name);

  constructor(private readonly prisma: PrismaService) {}

  // ─── Cart Lifecycle ──────────────────────────────────────────────────────────

  /**
   * Get or create a cart for the given user or guest session.
   */
  async getOrCreateCart(userId?: string, sessionId?: string): Promise<CartSummary> {
    let cart = await this.findCartRaw(userId, sessionId);

    if (cart) {
      return this.summarize(cart);
    }

    cart = await this.prisma.cart.create({
      data: {
        ...(userId ? { userId } : {}),
        ...(sessionId ? { sessionId } : {}),
        expiresAt: this.getCartExpiry(),
      },
      include: {
        items: {
          include: { product: this.productSelect(), variant: this.variantSelect() },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    this.logger.debug(
      `Created new cart: ${cart.id} for ${userId ? `user ${userId}` : `guest ${sessionId}`}`,
    );

    return this.buildCartSummary(cart);
  }

  /**
   * Get the cart with full details and calculated totals.
   */
  async getCart(userId?: string, sessionId?: string): Promise<CartSummary> {
    const cart = await this.findCartRaw(userId, sessionId);

    if (!cart) {
      return this.getOrCreateCart(userId, sessionId);
    }

    return this.summarize(cart);
  }

  // ─── Item Operations ─────────────────────────────────────────────────────────

  /**
   * Add an item to the cart with stock validation.
   */
  async addItem(dto: AddCartItemDto, userId?: string, sessionId?: string): Promise<CartSummary> {
    const product = await this.prisma.product.findUnique({
      where: { id: dto.productId },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (product.status !== 'ACTIVE') {
      throw new BadRequestException('Product is not available for purchase');
    }

    // If a variant was specified, resolve it and use its price/stock.
    // Otherwise fall back to the base product's price/stock.
    let variant: { id: string; price: unknown; quantity: number; isActive: boolean } | null = null;
    if (dto.variantId) {
      variant = await this.prisma.productVariant.findFirst({
        where: { id: dto.variantId, productId: dto.productId },
        select: { id: true, price: true, quantity: true, isActive: true },
      });

      if (!variant) {
        throw new NotFoundException('Variant not found for this product');
      }
      if (!variant.isActive) {
        throw new BadRequestException('The selected variant is not available');
      }
    } else {
      // A product sold in options (size, strap, colour…) needs one chosen;
      // otherwise the line would use the base product's price and stock.
      const activeVariants = await this.prisma.productVariant.count({
        where: { productId: dto.productId, isActive: true },
      });
      if (activeVariants > 0) {
        throw new BadRequestException(
          'Please choose an option for this product on its page before adding it to the cart.',
        );
      }
    }

    const availableStock = variant ? variant.quantity : product.quantity;
    const lineUnitPrice = variant ? variant.price : product.price;

    if (availableStock < dto.quantity) {
      throw new BadRequestException(`Insufficient stock. Only ${availableStock} items available.`);
    }

    const cartSummary = await this.getOrCreateCart(userId, sessionId);

    const existingItem = await this.prisma.cartItem.findFirst({
      where: {
        cartId: cartSummary.id,
        productId: dto.productId,
        variantId: dto.variantId || null,
      },
    });

    if (existingItem) {
      const newQuantity = existingItem.quantity + dto.quantity;

      if (availableStock < newQuantity) {
        throw new BadRequestException(
          `Cannot add ${dto.quantity} more. You already have ${existingItem.quantity} in cart and only ${availableStock} are available.`,
        );
      }

      await this.prisma.cartItem.update({
        where: { id: existingItem.id },
        data: { quantity: newQuantity, price: lineUnitPrice as never },
      });
    } else {
      await this.prisma.cartItem.create({
        data: {
          cartId: cartSummary.id,
          productId: dto.productId,
          variantId: dto.variantId || null,
          quantity: dto.quantity,
          price: lineUnitPrice as never,
        },
      });
    }

    // Kept for Admin → Analytics: cart rows disappear at checkout or removal.
    // Never lets a logging problem fail the add itself.
    try {
      await this.prisma.cartAddEvent.create({
        data: {
          productId: dto.productId,
          variantId: dto.variantId || null,
          quantity: dto.quantity,
          userId: userId ?? null,
          sessionId: userId ? null : (sessionId ?? null),
        },
      });
    } catch {
      // analytics only
    }

    return this.getCartByIdSummary(cartSummary.id);
  }

  /**
   * Update the quantity of a specific cart item.
   */
  async updateItemQuantity(
    itemId: string,
    dto: UpdateCartItemDto,
    userId?: string,
    sessionId?: string,
  ): Promise<CartSummary> {
    const cartItem = await this.prisma.cartItem.findUnique({
      where: { id: itemId },
      include: { cart: true, product: true, variant: true },
    });

    if (!cartItem) {
      throw new NotFoundException('Cart item not found');
    }

    this.verifyCartOwnership(cartItem.cart, userId, sessionId);

    const availableStock = cartItem.variant ? cartItem.variant.quantity : cartItem.product.quantity;

    if (availableStock < dto.quantity) {
      throw new BadRequestException(`Insufficient stock. Only ${availableStock} items available.`);
    }

    await this.prisma.cartItem.update({
      where: { id: itemId },
      data: { quantity: dto.quantity },
    });

    return this.getCartByIdSummary(cartItem.cartId);
  }

  /**
   * Remove a specific item from the cart.
   */
  async removeItem(itemId: string, userId?: string, sessionId?: string): Promise<CartSummary> {
    const cartItem = await this.prisma.cartItem.findUnique({
      where: { id: itemId },
      include: { cart: true },
    });

    if (!cartItem) {
      throw new NotFoundException('Cart item not found');
    }

    this.verifyCartOwnership(cartItem.cart, userId, sessionId);

    await this.prisma.cartItem.delete({ where: { id: itemId } });

    return this.getCartByIdSummary(cartItem.cartId);
  }

  /**
   * Remove all items from the cart.
   */
  async clearCart(userId?: string, sessionId?: string): Promise<CartSummary> {
    const cart = await this.findCartRaw(userId, sessionId);

    if (!cart) {
      throw new NotFoundException('Cart not found');
    }

    await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });

    await this.prisma.cart.update({
      where: { id: cart.id },
      data: { couponCode: null, discount: 0 },
    });

    return this.getCartByIdSummary(cart.id);
  }

  // ─── Coupon Operations ────────────────────────────────────────────────────────

  /**
   * Apply a coupon code to the cart.
   *
   * Validates the coupon exists, is active, has not expired, and has not
   * exceeded its usage limit. Calculates the discount based on coupon type
   * (percentage or fixed amount) and minimum order requirements.
   *
   * @param dto - Coupon code to apply
   * @param userId - Authenticated user ID (optional)
   * @param sessionId - Guest session identifier (optional)
   * @returns Updated cart summary with discount applied
   */
  async applyCoupon(
    dto: ApplyCouponDto,
    userId?: string,
    sessionId?: string,
  ): Promise<CartSummary> {
    // Coupons are for signed-in customers only (guest orders can't use one).
    if (!userId) {
      throw new BadRequestException(COUPON_SIGN_IN_REQUIRED);
    }

    const cart = await this.findCartRaw(userId, sessionId);

    if (!cart) {
      throw new NotFoundException('Cart not found');
    }

    // Look up the coupon
    const coupon = await this.prisma.coupon.findUnique({
      where: { code: dto.code.toUpperCase() },
    });

    if (!coupon) {
      throw new BadRequestException('Invalid coupon code');
    }

    const lines = this.couponLines(this.buildCartSummary(cart).items);
    const problem = await this.couponProblem(coupon, lines);
    if (problem) {
      throw new BadRequestException(problem);
    }
    const discount = calculateCouponDiscount(coupon, couponEligibleAmount(coupon, lines));

    // Apply coupon to cart
    await this.prisma.cart.update({
      where: { id: cart.id },
      data: {
        couponCode: coupon.code,
        discount,
      },
    });

    this.logger.log(
      `Applied coupon "${coupon.code}" to cart ${cart.id}: discount ৳${discount.toFixed(2)}`,
    );

    return this.getCartByIdSummary(cart.id);
  }

  /**
   * Remove the applied coupon from the cart.
   *
   * @param userId - Authenticated user ID (optional)
   * @param sessionId - Guest session identifier (optional)
   * @returns Updated cart summary with coupon removed
   */
  async removeCoupon(userId?: string, sessionId?: string): Promise<CartSummary> {
    const cart = await this.findCartRaw(userId, sessionId);

    if (!cart) {
      throw new NotFoundException('Cart not found');
    }

    if (!cart.couponCode) {
      throw new BadRequestException('No coupon is applied to this cart');
    }

    await this.prisma.cart.update({
      where: { id: cart.id },
      data: {
        couponCode: null,
        discount: 0,
      },
    });

    this.logger.log(`Removed coupon from cart ${cart.id}`);

    return this.getCartByIdSummary(cart.id);
  }

  // ─── Cart Merge ───────────────────────────────────────────────────────────────

  /**
   * Merge a guest cart into an authenticated user's cart.
   */
  async mergeGuestCart(userId: string, sessionId: string): Promise<CartSummary> {
    const guestCart = await this.prisma.cart.findFirst({
      where: { sessionId, userId: null },
      include: { items: true },
    });

    if (!guestCart || guestCart.items.length === 0) {
      return this.getOrCreateCart(userId);
    }

    const userCartSummary = await this.getOrCreateCart(userId);
    const userCartId = userCartSummary.id;

    for (const guestItem of guestCart.items) {
      const existingItem = await this.prisma.cartItem.findFirst({
        where: {
          cartId: userCartId,
          productId: guestItem.productId,
          variantId: guestItem.variantId,
        },
      });

      if (existingItem) {
        await this.prisma.cartItem.update({
          where: { id: existingItem.id },
          data: { quantity: existingItem.quantity + guestItem.quantity },
        });
      } else {
        await this.prisma.cartItem.create({
          data: {
            cartId: userCartId,
            productId: guestItem.productId,
            variantId: guestItem.variantId,
            quantity: guestItem.quantity,
            price: guestItem.price,
          },
        });
      }
    }

    await this.prisma.cart.delete({ where: { id: guestCart.id } });

    this.logger.log(
      `Merged guest cart ${guestCart.id} (${guestCart.items.length} items) into user cart ${userCartId}`,
    );

    return this.getCartByIdSummary(userCartId);
  }

  /**
   * Get a cart by ID with calculated totals.
   */
  async getCartByIdSummary(cartId: string): Promise<CartSummary> {
    const rawCart = await this.prisma.cart.findUnique({
      where: { id: cartId },
      include: {
        items: {
          include: { product: this.productSelect(), variant: this.variantSelect() },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!rawCart) {
      throw new NotFoundException('Cart not found');
    }

    const cart = await this.purgeInvalidItems(rawCart);
    return this.summarize(cart);
  }

  // ─── Private Helpers ────────────────────────────────────────────────────────

  private async findCartRaw(userId?: string, sessionId?: string) {
    if (!userId && !sessionId) {
      return null;
    }

    const cart = await this.prisma.cart.findFirst({
      where: {
        ...(userId ? { userId } : { sessionId, userId: null }),
      },
      include: {
        items: {
          include: { product: this.productSelect(), variant: this.variantSelect() },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!cart) {
      return cart;
    }
    return this.purgeInvalidItems(cart);
  }

  /**
   * Strip cart items whose underlying product was archived or whose
   * variant was deactivated. Cart items reference live product/variant
   * rows; if the admin pulls a product from sale the customer should not
   * be allowed to check it out. Deletes the row in the DB AND removes it
   * from the in-memory cart object so callers see the post-purge state.
   * Records the removed item names on the cart so buildCartSummary can
   * surface them to the frontend as a one-time notice.
   */
  private async purgeInvalidItems(cart: any) {
    const removed: { name: string; reason: 'archived' | 'variant_inactive' }[] = [];
    const survivors: any[] = [];
    const deletions: string[] = [];
    for (const item of cart.items as any[]) {
      const productArchived = item.product?.status === 'ARCHIVED';
      const variantInactive = item.variant && item.variant.isActive === false;
      if (productArchived) {
        removed.push({
          name: item.product?.name ?? 'Unknown item',
          reason: 'archived',
        });
        deletions.push(item.id);
        continue;
      }
      if (variantInactive) {
        removed.push({
          name: item.variant?.name
            ? `${item.product?.name ?? 'Unknown'} (${item.variant.name})`
            : (item.product?.name ?? 'Unknown item'),
          reason: 'variant_inactive',
        });
        deletions.push(item.id);
        continue;
      }
      survivors.push(item);
    }
    if (deletions.length > 0) {
      await this.prisma.cartItem.deleteMany({
        where: { id: { in: deletions } },
      });
    }
    cart.items = survivors;
    cart.__removedItems = removed;
    return cart;
  }

  private productSelect() {
    return {
      select: {
        id: true,
        name: true,
        slug: true,
        price: true,
        compareAtPrice: true,
        sku: true,
        quantity: true,
        images: true,
        status: true,
        categoryId: true,
      },
    };
  }

  private variantSelect() {
    return {
      select: {
        id: true,
        name: true,
        sku: true,
        price: true,
        compareAtPrice: true,
        quantity: true,
        isActive: true,
        attributeValues: {
          select: {
            value: true,
            attribute: { select: { id: true, name: true, type: true } },
          },
        },
      },
    };
  }

  private couponLines(items: CartItemWithProduct[]) {
    return items.map((i) => ({
      productId: i.productId,
      categoryId: (i.product as { categoryId?: string | null }).categoryId ?? null,
      lineTotal: i.lineTotal,
    }));
  }

  /** Why this coupon gives nothing on these items, in words for the customer; null when it works. */
  private async couponProblem(coupon: Coupon, lines: CouponLine[]): Promise<string | null> {
    const now = new Date();
    if (!coupon.isActive) {
      return 'This coupon is no longer active';
    }
    if (coupon.expiresAt && coupon.expiresAt < now) {
      return 'This coupon has expired';
    }
    if (coupon.startsAt > now) {
      return 'This coupon is not yet active';
    }
    if (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit) {
      return 'This coupon has reached its usage limit';
    }
    // A product coupon only discounts its own products in the cart, and its
    // minimum counts only those products.
    const eligible = couponEligibleAmount(coupon, lines);
    if (isScopedCoupon(coupon) && eligible <= 0) {
      // Only products the shop shows; a category coupon isn't about single products.
      const products =
        coupon.applicableCategories.length > 0
          ? []
          : await this.prisma.product.findMany({
              where: {
                id: { in: coupon.applicableProducts },
                status: { in: ['ACTIVE', 'OUT_OF_STOCK'] },
              },
              select: { name: true },
              orderBy: { name: 'asc' },
            });
      return couponProductsMessage(products.map((p) => p.name));
    }
    const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
    return couponMinimumError(coupon, subtotal, eligible);
  }

  /**
   * Cart summary with the coupon discount worked out again from what is in
   * the cart now, so removing a coupon's product (or changing quantities)
   * updates the discount. Guest carts never keep a coupon.
   */
  private async summarize(cart: any): Promise<CartSummary> {
    const summary = this.buildCartSummary(cart);
    if (!cart.couponCode) {
      return summary;
    }
    let discount = 0;
    let couponMessage: string | null = null;
    let couponCode: string | null = cart.couponCode;
    if (!cart.userId) {
      couponCode = null;
    } else {
      const coupon = await this.prisma.coupon.findUnique({ where: { code: cart.couponCode } });
      const lines = this.couponLines(summary.items);
      couponMessage = coupon
        ? await this.couponProblem(coupon, lines)
        : 'This coupon is no longer available';
      if (coupon && !couponMessage) {
        discount = calculateCouponDiscount(coupon, couponEligibleAmount(coupon, lines));
      }
    }
    if (couponCode !== cart.couponCode || Math.abs(discount - Number(cart.discount || 0)) > 0.004) {
      await this.prisma.cart.update({
        where: { id: cart.id },
        data: { couponCode, discount },
      });
    }
    return {
      ...summary,
      couponCode,
      couponMessage,
      discount,
      total: Math.max(0, summary.subtotal - discount),
    };
  }

  private buildCartSummary(cart: any): CartSummary {
    const items: CartItemWithProduct[] = (cart.items || []).map((item: any) => {
      let variant: CartItemVariantSummary | null = null;
      if (item.variant) {
        const options: Record<string, string> = {};
        for (const av of item.variant.attributeValues ?? []) {
          if (av?.attribute?.name) {
            options[av.attribute.name] = av.value;
          }
        }
        variant = {
          id: item.variant.id,
          name: item.variant.name,
          sku: item.variant.sku,
          price: Number(item.variant.price),
          quantity: item.variant.quantity,
          isActive: item.variant.isActive,
          options,
        };
      }
      return {
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        price: Number(item.price),
        lineTotal: Number(item.price) * item.quantity,
        product: {
          ...item.product,
          stock: item.product.quantity,
        },
        variant,
      };
    });

    const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
    const discount = Number(cart.discount || 0);
    const total = Math.max(0, subtotal - discount);
    const itemCount = items.reduce((count, item) => count + item.quantity, 0);

    return {
      id: cart.id,
      userId: cart.userId,
      sessionId: cart.sessionId,
      items,
      subtotal,
      discount,
      total,
      itemCount,
      couponCode: cart.couponCode || null,
      couponMessage: null,
      // Surfaced from purgeInvalidItems — empty when nothing was stripped.
      removedItems: cart.__removedItems ?? [],
      createdAt: cart.createdAt,
      updatedAt: cart.updatedAt,
    };
  }

  private verifyCartOwnership(cart: any, userId?: string, sessionId?: string): void {
    if (userId && cart.userId === userId) {
      return;
    }
    if (sessionId && cart.sessionId === sessionId && !cart.userId) {
      return;
    }

    throw new BadRequestException('You do not have access to this cart');
  }

  private getCartExpiry(): Date {
    const expiry = new Date();
    expiry.setDate(expiry.getDate() + 30);
    return expiry;
  }
}
