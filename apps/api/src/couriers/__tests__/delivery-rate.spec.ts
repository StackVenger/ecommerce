import { countsFromPercent, deliveryLevel, leastCounts, overallRate } from '../delivery-rate';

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

describe('parcel counts from Steadfast percentages', () => {
  const f = (volumeRange: string | null, successRate: number, cancellationRate: number | null) => ({
    volumeRange,
    successRate,
    cancellationRate,
  });

  it('finds the one split that fits an exact total', () => {
    expect(countsFromPercent(f('3', 66, 33))).toEqual({ total: 3, delivered: 2, returned: 1 });
    // Saved before the cancellation percentage was kept.
    expect(countsFromPercent(f('5', 100, null))).toEqual({ total: 5, delivered: 5, returned: 0 });
  });

  it('is exact for every split Steadfast gives an exact total for', () => {
    for (let total = 1; total < 10; total++) {
      for (let delivered = 0; delivered <= total; delivered++) {
        const returned = total - delivered;
        const percent = (n: number) => Math.floor((n * 100) / total);
        for (const cancelled of [percent(returned), null]) {
          expect(countsFromPercent(f(`${total}`, percent(delivered), cancelled))).toEqual({
            total,
            delivered,
            returned,
          });
        }
      }
    }
  });

  it('never makes up a count', () => {
    expect(countsFromPercent(f('10+', 92, 7))).toBeNull();
    expect(countsFromPercent(f(null, 92, 7))).toBeNull();
    expect(countsFromPercent(f('3', 50, 50))).toBeNull();
    expect(leastCounts(f('3', 66, 33))).toBeNull();
    expect(leastCounts(f('10+', 92, null))).toBeNull();
  });

  it('gives the fewest parcels for a step', () => {
    expect(leastCounts(f('50+', 92, 7))).toEqual({ total: 50, delivered: 46, returned: 4 });
    expect(leastCounts(f('10+', 100, 0))).toEqual({ total: 10, delivered: 10, returned: 0 });
    expect(leastCounts(f('100+', 99, 0))).toEqual({ total: 100, delivered: 99, returned: 1 });
  });

  it('lets both couriers be combined', () => {
    const steadfast = countsFromPercent(f('3', 66, 33))!;
    expect(
      overallRate([c(100, 2, 0), c(66, steadfast.delivered, steadfast.returned)]),
    ).toMatchObject({ rate: 80, basis: 'counts' });
  });
});
