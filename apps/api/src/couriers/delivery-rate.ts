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

export interface ParcelCounts {
  total: number;
  delivered: number;
  returned: number;
}

interface VolumeFigures {
  /** Finished parcels as Steadfast gives them: "7" is exact, "10+" a step. */
  volumeRange: string | null;
  /** Whole percents, each rounded down. */
  successRate: number | null;
  cancellationRate: number | null;
}

/**
 * The parcel counts behind Steadfast's percentages. With an exact total only
 * one split fits them (3 parcels at 66% are 2 delivered and 1 cancelled).
 * Null when the total is only a step, or nothing fits.
 */
export function countsFromPercent(f: VolumeFigures): ParcelCounts | null {
  const total = /^\d{1,2}$/.test(f.volumeRange ?? '') ? Number(f.volumeRange) : 0;
  const percent = (n: number) => Math.floor((n * 100) / total);
  for (let delivered = 0; total > 0 && delivered <= total; delivered++) {
    const returned = total - delivered;
    if (
      percent(delivered) === f.successRate &&
      (f.cancellationRate === null || percent(returned) === f.cancellationRate)
    ) {
      return { total, delivered, returned };
    }
  }
  return null;
}

/** The fewest parcels that fit a step such as "10+" and its percentages. */
export function leastCounts(f: VolumeFigures): ParcelCounts | null {
  const total = Number(/^(\d+)\+$/.exec(f.volumeRange ?? '')?.[1] ?? 0);
  if (!total || f.successRate === null || f.cancellationRate === null) {
    return null;
  }
  // The percentages are rounded down, so 0% next to 99% is still a parcel.
  const least = (rate: number, other: number) =>
    other === 100 ? 0 : Math.max(1, Math.ceil((total * rate) / 100));
  return {
    total,
    delivered: least(f.successRate, f.cancellationRate),
    returned: least(f.cancellationRate, f.successRate),
  };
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
