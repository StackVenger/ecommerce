import { couponEnd, couponStart } from '../coupon-dates';

describe('coupon dates', () => {
  it('starts at midnight in Bangladesh', () => {
    expect(couponStart('2026-12-24').toISOString()).toBe('2026-12-23T18:00:00.000Z');
  });

  it('keeps the coupon working through its last day', () => {
    expect(couponEnd('2026-12-24').toISOString()).toBe('2026-12-24T17:59:59.999Z');
  });

  it('leaves an exact time as given', () => {
    expect(couponEnd('2026-12-24T10:00:00.000Z').toISOString()).toBe('2026-12-24T10:00:00.000Z');
  });
});
