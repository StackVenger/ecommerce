import { IsBoolean, IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

/**
 * Supported payment methods for checkout.
 */
export enum PaymentMethod {
  CARD = 'CARD',
  COD = 'COD',
  BKASH = 'BKASH',
}

/**
 * DTO for validating checkout data before order creation.
 *
 * Signed-in customers either pick a saved address (`addressId`) or type one
 * in (the inline shipping fields), optionally keeping it (`saveAddress`).
 * Guests always type the address and their contact details.
 *
 * POST /checkout/validate
 */
export class CheckoutDto {
  /** ID of the shipping address (required for authenticated users, optional for guests) */
  @IsString()
  @IsOptional()
  addressId?: string;

  /** Delivery option; defaults to 'standard' (the only one the checkout offers). */
  @IsString()
  @IsOptional()
  shippingMethodId?: string;

  /** Signed-in customer typed a new address: keep it in their address book. */
  @IsBoolean()
  @IsOptional()
  saveAddress?: boolean;

  /** Payment method to use */
  @IsEnum(PaymentMethod, {
    message: `paymentMethod must be one of: ${Object.values(PaymentMethod).join(', ')}`,
  })
  @IsNotEmpty()
  paymentMethod: PaymentMethod;

  /** Optional coupon code to apply */
  @IsString()
  @IsOptional()
  couponCode?: string;

  // ─── Guest contact info ──────────────────────────────────

  @IsString()
  @IsOptional()
  guestFullName?: string;

  @IsEmail()
  @IsOptional()
  guestEmail?: string;

  @IsString()
  @IsOptional()
  guestPhone?: string;

  // ─── Inline shipping address (guests, or a new address) ──

  @IsString()
  @IsOptional()
  shippingFullName?: string;

  @IsString()
  @IsOptional()
  shippingPhone?: string;

  @IsString()
  @IsOptional()
  shippingAddressLine1?: string;

  @IsString()
  @IsOptional()
  shippingAddressLine2?: string;

  @IsString()
  @IsOptional()
  shippingDivision?: string;

  @IsString()
  @IsOptional()
  shippingDistrict?: string;

  @IsString()
  @IsOptional()
  shippingArea?: string;

  @IsString()
  @IsOptional()
  shippingPostalCode?: string;
}
