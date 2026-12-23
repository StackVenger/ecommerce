import { Injectable } from '@nestjs/common';

import {
  CourierReply,
  courierFetch,
  rateFromCounts,
  toCount,
  toPercent,
  toText,
} from './courier-http';
import {
  CourierApiError,
  CourierCredentials,
  CourierLookupResult,
  CustomerHistoryProvider,
} from './courier-types';
import { CourierUrls, DEFAULT_COURIER_URLS } from './courier-urls';

/**
 * Steadfast customer history: GET /fraud_check/score/{phone}.
 *
 * The older GET /fraud_check/{phone} must not be used: Steadfast retired it on
 * 27 September 2026 and it now answers 0 for every count. The score endpoint
 * reports percentages and a volume band; parcel counts are usually null.
 * Lookups have a small quota of their own (429 once used up).
 */
@Injectable()
export class SteadfastCustomerHistoryService implements CustomerHistoryProvider {
  readonly courier = 'STEADFAST' as const;

  /** The balance endpoint needs valid keys and does not use the lookup quota. */
  async testConnection(
    credentials: CourierCredentials,
    urls: CourierUrls = DEFAULT_COURIER_URLS.STEADFAST,
  ): Promise<void> {
    const reply = await this.get(`${urls.baseUrl}/get_balance`, credentials);
    this.assertAnswered(reply);
  }

  async lookup(
    phone: string,
    credentials: CourierCredentials,
    urls: CourierUrls = DEFAULT_COURIER_URLS.STEADFAST,
  ): Promise<CourierLookupResult> {
    const reply = await this.get(
      `${urls.baseUrl}/fraud_check/score/${encodeURIComponent(phone)}`,
      credentials,
    );
    this.assertAnswered(reply);
    return parseSteadfastScore(reply.json ?? {});
  }

  private get(url: string, credentials: CourierCredentials): Promise<CourierReply> {
    return courierFetch({
      courier: 'Steadfast',
      url,
      headers: { 'Api-Key': credentials.apiKey ?? '', 'Secret-Key': credentials.secretKey ?? '' },
    });
  }

  private assertAnswered({ status, json }: CourierReply): void {
    // Steadfast can also report the failure in the body.
    const code = status === 200 ? (toCount(json?.status) ?? 200) : status;
    if (code === 401) {
      throw new CourierApiError('AUTH', 'Steadfast rejected the API key or secret key.');
    }
    if (code === 403) {
      throw new CourierApiError(
        'NOT_PERMITTED',
        'Steadfast does not allow this for your account. Check that the account is active.',
      );
    }
    if (code === 429 || json?.error) {
      throw new CourierApiError('RATE_LIMITED', 'The Steadfast lookup limit has been reached.');
    }
    if (code !== 200 || !json) {
      throw new CourierApiError('BAD_RESPONSE', 'Steadfast sent an answer we could not read.');
    }
  }
}

export function parseSteadfastScore(json: Record<string, unknown>): CourierLookupResult {
  if (!('delivery_ratio' in json)) {
    throw new CourierApiError('BAD_RESPONSE', 'Steadfast sent an answer we could not read.');
  }
  const delivered = toCount(json.delivered_count);
  const returned = toCount(json.cancelled_count);
  const ratio = toPercent(json.delivery_ratio);
  const cancelRatio = toPercent(json.cancellation_ratio) ?? toPercent(json.return_ratio);
  // 0% delivered and 0% cancelled is "no parcels", not a 0% customer.
  const hasRate = ratio !== null && ratio + (cancelRatio ?? 0) > 0;
  const successRate = hasRate ? ratio : rateFromCounts(delivered, returned);

  return {
    hasHistory: successRate !== null,
    stats: {
      totalParcels: delivered !== null && returned !== null ? delivered + returned : null,
      deliveredParcels: delivered,
      returnedParcels: returned,
      successRate,
      cancellationRate: hasRate ? cancelRatio : null,
      volumeRange: toText(json.volume_range),
      riskLevel: toText(json.level),
      riskScore: json.score === null || json.score === undefined ? null : toPercent(json.score),
      customerRating: null,
      fraudReports: toCount(json.total_reports),
      fraudCategories: toCategories(json.fraud_categories),
    },
  };
}

/** { no_response: 3 } as sent, worst first; null for none (sent as []). */
function toCategories(value: unknown): Record<string, number> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const entries = Object.entries(value)
    .map(([code, times]) => [code.slice(0, 60), toCount(times)] as const)
    .filter((e): e is readonly [string, number] => !!e[1])
    .slice(0, 20);
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}
