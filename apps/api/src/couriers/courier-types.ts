import type { CourierUrls } from './courier-urls';
import type { CourierName } from '@prisma/client';

/** What a courier told us about a phone number. Null = the courier did not say. */
export interface CourierStats {
  totalParcels: number | null;
  deliveredParcels: number | null;
  returnedParcels: number | null;
  /** 0-100. */
  successRate: number | null;
  /** 0-100, as the courier gives it. */
  cancellationRate: number | null;
  volumeRange: string | null;
  riskLevel: string | null;
  riskScore: number | null;
  customerRating: string | null;
  fraudReports: number | null;
  /** What the reports were about: code => times reported. */
  fraudCategories: Record<string, number> | null;
}

export interface CourierLookupResult {
  /** False when the courier answered but has no parcels for this customer. */
  hasHistory: boolean;
  stats: CourierStats;
}

export type CourierErrorCode =
  | 'AUTH'
  | 'NOT_PERMITTED'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'UNAVAILABLE'
  | 'BAD_RESPONSE';

/** Messages are written by us: never the courier's raw reply, which may echo secrets. */
export class CourierApiError extends Error {
  constructor(
    readonly code: CourierErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CourierApiError';
  }
}

export type CourierCredentials = Record<string, string>;

export interface CustomerHistoryProvider {
  readonly courier: CourierName;
  /** Checks the keys without looking up any customer. */
  testConnection(credentials: CourierCredentials, urls?: CourierUrls): Promise<void>;
  lookup(
    phone: string,
    credentials: CourierCredentials,
    urls?: CourierUrls,
  ): Promise<CourierLookupResult>;
}

export const EMPTY_STATS: CourierStats = {
  totalParcels: null,
  deliveredParcels: null,
  returnedParcels: null,
  successRate: null,
  cancellationRate: null,
  volumeRange: null,
  riskLevel: null,
  riskScore: null,
  customerRating: null,
  fraudReports: null,
  fraudCategories: null,
};
