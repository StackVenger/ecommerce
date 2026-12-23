import { BadRequestException, ConflictException } from '@nestjs/common';

import { OrderStatus } from '../dto/update-order-status.dto';
import { OrdersService } from '../orders.service';
import { screeningStub } from '../../security/__tests__/screening-stub';

/** "Returned" in the admin dialog always failed; stock and payment must follow a return. */
describe('OrdersService.updateStatus — returns', () => {
  function build(
    status: string,
    opts: { claimed?: number; stockCommitted?: boolean; payment?: object | null } = {},
  ) {
    const tx: any = {
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: opts.claimed ?? 1 }),
        update: jest.fn().mockResolvedValue({ id: 'o1', shippingCost: 60, items: [] }),
      },
      orderItem: {
        findMany: jest.fn().mockResolvedValue([
          { productId: 'p1', variantId: 'v1', quantity: 2 },
          { productId: 'p2', variantId: null, quantity: 1 },
        ]),
      },
      productVariant: { update: jest.fn() },
      product: {
        update: jest.fn(),
        findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE', quantity: 5, variants: [] }),
      },
      orderShipping: { upsert: jest.fn(), updateMany: jest.fn() },
      payment: {
        findFirst: jest
          .fn()
          .mockResolvedValue(
            opts.payment === undefined
              ? { id: 'pay1', method: 'CASH_ON_DELIVERY', status: 'PAID' }
              : opts.payment,
          ),
        update: jest.fn(),
      },
    };
    const prisma: any = {
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'o1',
          orderNumber: 'ORD-1',
          status,
          notes: null,
          stockCommitted: opts.stockCommitted ?? true,
        }),
      },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    const service = new OrdersService(
      prisma,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      screeningStub() as any,
    );
    return { service, tx };
  }

  it('puts the items back in stock once and records the COD money as refunded', async () => {
    const { service, tx } = build('DELIVERED');
    await service.updateStatus('o1', { status: OrderStatus.RETURNED, notifyCustomer: false });
    expect(tx.productVariant.update).toHaveBeenCalledWith({
      where: { id: 'v1' },
      data: { quantity: { increment: 2 } },
    });
    expect(tx.product.update).toHaveBeenCalledWith({
      where: { id: 'p2' },
      data: { quantity: { increment: 1 } },
    });
    expect(tx.order.update.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ status: 'RETURNED', stockCommitted: false }),
    );
    expect(tx.payment.update).toHaveBeenCalledWith({
      where: { id: 'pay1' },
      data: { status: 'REFUNDED', refundedAt: expect.any(Date) },
    });
  });

  it('allows a courier return of a shipped, unpaid order without touching the payment', async () => {
    const { service, tx } = build('SHIPPED', {
      payment: { id: 'pay1', method: 'CASH_ON_DELIVERY', status: 'PENDING' },
    });
    await service.updateStatus('o1', { status: OrderStatus.RETURNED, notifyCustomer: false });
    expect(tx.productVariant.update).toHaveBeenCalled();
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('does not restore stock that was never taken', async () => {
    const { service, tx } = build('DELIVERED', { stockCommitted: false });
    await service.updateStatus('o1', { status: OrderStatus.RETURNED, notifyCustomer: false });
    expect(tx.productVariant.update).not.toHaveBeenCalled();
    expect(tx.product.update).not.toHaveBeenCalled();
  });

  it('refuses a second, simultaneous status change before moving any stock', async () => {
    const { service, tx } = build('DELIVERED', { claimed: 0 });
    await expect(
      service.updateStatus('o1', { status: OrderStatus.RETURNED, notifyCustomer: false }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.orderItem.findMany).not.toHaveBeenCalled();
    expect(tx.productVariant.update).not.toHaveBeenCalled();
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('cannot return an order twice', async () => {
    const { service } = build('RETURNED');
    await expect(
      service.updateStatus('o1', { status: OrderStatus.RETURNED, notifyCustomer: false }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
