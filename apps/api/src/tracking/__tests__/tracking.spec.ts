import { TrackingService } from '../tracking.service';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130 Safari/537.36';

function build(opts: { recentView?: boolean; recentSearch?: boolean; status?: string } = {}) {
  const prisma: any = {
    product: {
      findUnique: jest.fn().mockResolvedValue({ id: 'p1', status: opts.status ?? 'ACTIVE' }),
      update: jest.fn().mockReturnValue('update'),
    },
    productViewEvent: {
      findFirst: jest.fn().mockResolvedValue(opts.recentView ? { id: 'e' } : null),
      create: jest.fn().mockReturnValue('create'),
    },
    searchLog: {
      findFirst: jest.fn().mockResolvedValue(opts.recentSearch ? { id: 's' } : null),
      create: jest.fn(),
    },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  return { service: new TrackingService(prisma), prisma };
}

describe('TrackingService.recordView', () => {
  it('counts a shopper view: an event plus the all-time counter', async () => {
    const { service, prisma } = build();
    expect(await service.recordView('p1', { visitorId: 'v1', userAgent: UA })).toBe(true);
    expect(prisma.productViewEvent.create).toHaveBeenCalledWith({
      data: { productId: 'p1', userId: null, sessionId: 'v1', ipAddress: null },
    });
    expect(prisma.product.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { viewCount: { increment: 1 } },
    });
    expect(prisma.productViewEvent.findFirst.mock.calls[0][0].where).toEqual(
      expect.objectContaining({ productId: 'p1', sessionId: 'v1' }),
    );
  });

  it('counts the same person once within half an hour', async () => {
    const { service, prisma } = build({ recentView: true });
    expect(await service.recordView('p1', { userId: 'u1', userAgent: UA })).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('ignores staff, bots and hidden products', async () => {
    expect(await build().service.recordView('p1', { role: 'ADMIN', userAgent: UA })).toBe(false);
    expect(await build().service.recordView('p1', { userAgent: 'Googlebot/2.1' })).toBe(false);
    expect(await build().service.recordView('p1', { userAgent: undefined })).toBe(false);
    expect(await build({ status: 'DRAFT' }).service.recordView('p1', { userAgent: UA })).toBe(
      false,
    );
  });
});

describe('TrackingService.recordSearch', () => {
  it('logs the term in lower case with the result count', async () => {
    const { service, prisma } = build();
    expect(await service.recordSearch('  Casio ', 16, { visitorId: 'v1', userAgent: UA })).toBe(
      true,
    );
    expect(prisma.searchLog.create).toHaveBeenCalledWith({
      data: { term: 'casio', resultsCount: 16, userId: null, sessionId: 'v1' },
    });
  });

  it('does not log a repeat of the same search, staff searches or empty terms', async () => {
    expect(
      await build({ recentSearch: true }).service.recordSearch('casio', 1, {
        visitorId: 'v1',
        userAgent: UA,
      }),
    ).toBe(false);
    expect(
      await build().service.recordSearch('casio', 1, { role: 'SUPER_ADMIN', userAgent: UA }),
    ).toBe(false);
    expect(await build().service.recordSearch('   ', 1, { userAgent: UA })).toBe(false);
  });
});
