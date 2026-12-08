import { PaymentService } from '../payment.service';

/** /payment/stats and "mark COD paid" used statuses and methods the database does not have (SEC-12). */
describe('PaymentService uses the database payment statuses', () => {
  function build(payment: Record<string, unknown> | null = null) {
    const prisma = {
      payment: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: { toString: () => '2450' } } }),
        count: jest.fn().mockResolvedValue(3),
        findFirst: jest.fn().mockResolvedValue(payment),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const config = { get: jest.fn().mockReturnValue(undefined) };
    const service = new PaymentService(config as any, prisma as any, { emit: jest.fn() } as any);
    return { service, prisma };
  }

  it('totals PAID payments for the stats', async () => {
    const { service, prisma } = build();
    const stats = await service.getPaymentStats();
    expect(prisma.payment.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'PAID' } }),
    );
    expect(stats.totalRevenue).toBe(2450);
  });

  it('marks a cash-on-delivery payment PAID', async () => {
    const payment = { id: 'pay1', method: 'CASH_ON_DELIVERY', status: 'PENDING', amount: 1200 };
    const { service, prisma } = build();
    jest.spyOn(service, 'getPaymentByOrderId').mockResolvedValue(payment as any);
    const result = await service.markCODPaid('o1');
    expect(prisma.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'PAID' }) }),
    );
    expect(result.status).toBe('PAID');
  });
});
