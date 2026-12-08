import { NotFoundException } from '@nestjs/common';

import { PaymentService } from '../payment.service';

/** GET /payment/order/:orderId may only show a payment to its buyer or an admin. */
describe('PaymentService.getPaymentForViewer', () => {
  const record = {
    id: 'pay-1',
    orderId: 'order-1',
    method: 'COD',
    amount: 2450,
    currency: 'BDT',
    status: 'PENDING',
    createdAt: new Date(),
    order: { userId: 'owner', orderNumber: 'ORD-20261208-0001' },
  };

  function build(found: unknown) {
    const prisma = { payment: { findFirst: jest.fn().mockResolvedValue(found) } };
    const config = { get: jest.fn().mockReturnValue(undefined) };
    return { service: new PaymentService(config as any, prisma as any), prisma };
  }

  it('returns a summary without personal or provider data to the owner', async () => {
    const { service, prisma } = build(record);
    const result = await service.getPaymentForViewer('order-1', { id: 'owner', role: 'CUSTOMER' });
    expect(result).toEqual(
      expect.objectContaining({
        amount: 2450,
        status: 'PENDING',
        orderNumber: 'ORD-20261208-0001',
      }),
    );
    expect(result).not.toHaveProperty('order');
    const select = prisma.payment.findFirst.mock.calls[0][0].select;
    expect(select.providerResponse).toBeUndefined();
    expect(select.order.select).toEqual({ userId: true, orderNumber: true });
  });

  it('hides another customer’s payment behind a 404', async () => {
    const { service } = build(record);
    await expect(
      service.getPaymentForViewer('order-1', { id: 'someone-else', role: 'CUSTOMER' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('hides guest-order payments from customers but shows them to admins', async () => {
    const guest = { ...record, order: { ...record.order, userId: null } };
    await expect(
      build(guest).service.getPaymentForViewer('order-1', { id: 'u', role: 'CUSTOMER' }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      build(guest).service.getPaymentForViewer('order-1', { id: 'a', role: 'ADMIN' }),
    ).resolves.toEqual(expect.objectContaining({ id: 'pay-1' }));
  });
});
