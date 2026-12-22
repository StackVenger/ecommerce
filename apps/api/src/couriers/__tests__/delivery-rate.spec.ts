import { deliveryLevel, overallRate } from '../delivery-rate';

const c = (
  successRate: number | null,
  delivered: number | null = null,
  returned: number | null = null,
) => ({
  successRate,
  deliveredParcels: delivered,
  returnedParcels: returned,
});

describe('overall delivery success rate', () => {
  it('weights by parcels instead of averaging the percentages', () => {
    // 90/100 and 1/2: the average would say 70%.
    expect(overallRate([c(90, 90, 10), c(50, 1, 1)])).toEqual({
      rate: 89.22,
      level: 'high',
      basis: 'counts',
    });
  });

  it('uses the only courier that has a figure', () => {
    expect(overallRate([c(100), c(null)])).toEqual({ rate: 100, level: 'high', basis: 'single' });
  });

  it('shows the lower figure when parcel counts are missing', () => {
    expect(overallRate([c(95, 19, 1), c(55)])).toEqual({ rate: 55, level: 'low', basis: 'lowest' });
  });

  it('is empty, not 0, when no courier has a figure', () => {
    expect(overallRate([c(null), c(null)])).toEqual({ rate: null, level: null, basis: null });
  });

  it('has clear level limits', () => {
    expect([100, 80, 79.99, 60, 59.99, 0, null].map(deliveryLevel)).toEqual([
      'high',
      'high',
      'medium',
      'medium',
      'low',
      'low',
      null,
    ]);
  });
});
