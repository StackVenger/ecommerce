import { IsNotEmpty, IsString, IsEnum, IsOptional, IsBoolean, MaxLength } from 'class-validator';

/**
 * Valid order statuses and their allowed transitions.
 *
 * PENDING     → CONFIRMED, CANCELLED
 * CONFIRMED   → PROCESSING, CANCELLED
 * PROCESSING  → SHIPPED, CANCELLED
 * SHIPPED     → DELIVERED, RETURNED
 * DELIVERED   → RETURNED
 * RETURNED    → (terminal state)
 * CANCELLED   → (terminal state)
 * REFUNDED    → (terminal state)
 */
export enum OrderStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  PROCESSING = 'PROCESSING',
  SHIPPED = 'SHIPPED',
  DELIVERED = 'DELIVERED',
  CANCELLED = 'CANCELLED',
  REFUNDED = 'REFUNDED',
  RETURNED = 'RETURNED',
}

/**
 * Map of allowed status transitions.
 * Each key is a current status, and its value is the array of statuses
 * it can transition to.
 */
export const ORDER_STATUS_TRANSITIONS: Record<string, string[]> = {
  [OrderStatus.PENDING]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  [OrderStatus.CONFIRMED]: [OrderStatus.PROCESSING, OrderStatus.CANCELLED],
  [OrderStatus.PROCESSING]: [OrderStatus.SHIPPED, OrderStatus.CANCELLED],
  // RETURNED: the courier brings it back (refused or undeliverable) or the
  // customer returns it after delivery.
  [OrderStatus.SHIPPED]: [OrderStatus.DELIVERED, OrderStatus.RETURNED],
  [OrderStatus.DELIVERED]: [OrderStatus.RETURNED],
  [OrderStatus.RETURNED]: [],
  [OrderStatus.CANCELLED]: [],
  [OrderStatus.REFUNDED]: [],
};

/**
 * DTO for updating an order's status.
 *
 * PATCH /admin/orders/:id/status
 */
export class UpdateOrderStatusDto {
  /** The new order status */
  @IsEnum(OrderStatus, {
    message: `status must be one of: ${Object.values(OrderStatus).join(', ')}`,
  })
  @IsNotEmpty()
  status: OrderStatus;

  /** Optional note about why the status was changed */
  @IsString()
  @IsOptional()
  note?: string;

  /** When true, send the customer an email notifying them of the new status. */
  @IsBoolean()
  @IsOptional()
  notifyCustomer?: boolean;

  /** Courier's tracking number, saved on the order when it ships. */
  @IsString()
  @IsOptional()
  @MaxLength(100)
  trackingNumber?: string;

  /** Courier name (e.g. Pathao, Steadfast), saved with the tracking number. */
  @IsString()
  @IsOptional()
  @MaxLength(60)
  carrier?: string;
}
