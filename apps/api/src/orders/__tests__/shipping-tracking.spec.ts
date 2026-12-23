import { OrderStatus } from '../dto/update-order-status.dto';
import { OrdersService } from '../orders.service';
import { screeningStub } from '../../security/__tests__/screening-stub';

/** The admin entered courier and tracking number, but nothing saved them. */
describe('OrdersService.updateStatus — courier tracking', () => {
  function build(status: string) {
    const tx: any = {
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({ id: 'o1', shippingCost: 60, items: [] }),
      },
      orderShipping: { upsert: jest.fn(), updateMany: jest.fn() },
      payment: { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() },
    };
    const prisma: any = {
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'o1',
          orderNumber: 'ORD-1',
          status,
          notes: null,
          stockCommitted: true,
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

  it('saves courier, tracking number and ship time when the order ships', async () => {
    const { service, tx } = build('PROCESSING');
    await service.updateStatus('o1', {
      status: OrderStatus.SHIPPED,
      trackingNumber: ' PTH123 ',
      carrier: 'Pathao',
      notifyCustomer: false,
    });
    const call = tx.orderShipping.upsert.mock.calls[0][0];
    expect(call.where).toEqual({ orderId: 'o1' });
    expect(call.update).toEqual(
      expect.objectContaining({
        trackingNumber: 'PTH123',
        carrier: 'Pathao',
        shippedAt: expect.any(Date),
      }),
    );
  });

  it('stamps the delivery time when the order is delivered', async () => {
    const { service, tx } = build('SHIPPED');
    await service.updateStatus('o1', { status: OrderStatus.DELIVERED, notifyCustomer: false });
    expect(tx.orderShipping.updateMany).toHaveBeenCalledWith({
      where: { orderId: 'o1' },
      data: { deliveredAt: expect.any(Date) },
    });
  });
});
