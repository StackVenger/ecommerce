import { rateFromCounts } from './courier-http';

export type DeliveryLevel = 'high' | 'medium' | 'low';

export const HIGH_RATE = 80;
export const MEDIUM_RATE = 60;

export function deliveryLevel(rate: number | null): DeliveryLevel | null {
  if (rate === null) {
    return null;
  }
  return rate >= HIGH_RATE ? 'high' : rate >= MEDIUM_RATE ? 'medium' : 'low';
}

export interface CourierFigures {
  successRate: number | null;
  deliveredParcels: number | null;
  returnedParcels: number | null;
}

export interface OverallRate {
  rate: number | null;
  level: DeliveryLevel | null;
  /**
   * counts: delivered / completed over all couriers that answered.
   * single: only one courier has a figure.
   * lowest: more than one has a figure but not every one gave parcel counts,
   *         so they can't be weighted; the lower figure is shown.
   */
  basis: 'counts' | 'single' | 'lowest' | null;
}

/** One rate for the customer. Never a plain average of the couriers' percentages. */
export function overallRate(couriers: CourierFigures[]): OverallRate {
  const usable = couriers.filter((c) => c.successRate !== null);
  if (usable.length === 0) {
    return { rate: null, level: null, basis: null };
  }
  let rate: number;
  let basis: OverallRate['basis'];
  if (usable.length === 1) {
    rate = usable[0]!.successRate as number;
    basis = 'single';
  } else {
    const allCounted = usable.every(
      (c) => c.deliveredParcels !== null && c.returnedParcels !== null,
    );
    const combined = allCounted
      ? rateFromCounts(
          usable.reduce((n, c) => n + (c.deliveredParcels ?? 0), 0),
          usable.reduce((n, c) => n + (c.returnedParcels ?? 0), 0),
        )
      : null;
    rate = combined ?? Math.min(...usable.map((c) => c.successRate as number));
    basis = combined === null ? 'lowest' : 'counts';
  }
  return { rate, level: deliveryLevel(rate), basis };
}
