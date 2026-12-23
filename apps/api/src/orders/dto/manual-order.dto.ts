import { OrderSource } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Sources staff may choose. WEBSITE is only ever set by the checkout. */
export const MANUAL_ORDER_SOURCES = Object.values(OrderSource).filter((s) => s !== 'WEBSITE');

const trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : (value as unknown)));
/** Trimmed, and a blank optional field counts as not sent. */
const trimOptional = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : (value as unknown),
  );

export class ManualOrderItemDto {
  @IsString()
  @IsNotEmpty()
  productId!: string;

  @IsString()
  @IsOptional()
  variantId?: string;

  @IsInt()
  @Min(1)
  @Max(1000)
  quantity!: number;
}

/**
 * An order staff enter for a customer who ordered outside the website.
 *
 * POST /admin/orders
 */
export class ManualOrderDto {
  @IsIn(MANUAL_ORDER_SOURCES, { message: 'Choose where this order came from' })
  source!: OrderSource;

  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one product' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ManualOrderItemDto)
  items!: ManualOrderItemDto[];

  @trim()
  @IsString()
  @IsNotEmpty({ message: 'Customer name is required' })
  @MaxLength(100)
  customerName!: string;

  @IsString()
  @MaxLength(30)
  phone!: string;

  @trimOptional()
  @IsEmail({}, { message: 'Enter a valid email or leave it empty' })
  @IsOptional()
  email?: string;

  @trim()
  @IsString()
  @IsNotEmpty({ message: 'Address is required' })
  @MaxLength(300)
  address!: string;

  @IsString()
  @IsNotEmpty({ message: 'District is required' })
  @MaxLength(50)
  district!: string;

  @trimOptional()
  @IsString()
  @IsOptional()
  @MaxLength(100)
  area?: string;

  @trimOptional()
  @IsString()
  @IsOptional()
  @MaxLength(10)
  postalCode?: string;

  /** Taka off the products, agreed with the customer. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  discount?: number;

  /** Delivery charge agreed with the customer; the shop's usual charge when not sent. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000)
  @IsOptional()
  shippingCost?: number;

  /** The total staff saw. A price that changed meanwhile is refused, not charged. */
  @IsNumber({ maxDecimalPlaces: 2 })
  expectedTotal!: number;

  /** The customer has already paid the full amount. Only recorded; no gateway is called. */
  @IsBoolean()
  @IsOptional()
  paid?: boolean;

  @trimOptional()
  @IsString()
  @IsOptional()
  @MaxLength(1000)
  note?: string;
}
