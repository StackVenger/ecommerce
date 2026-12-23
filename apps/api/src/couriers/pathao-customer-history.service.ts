import { createHash } from 'crypto';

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

/** Login used by Pathao's own WooCommerce plugin: client id and secret only. */
const LOGIN_PATH = '/external/login';
/**
 * The merchant panel's customer success rate. Pathao does not document it for
 * the developer API, so an account may be refused (NOT_PERMITTED) even though
 * its keys are right.
 */
const HISTORY_PATH = '/user/success';

const TOKEN_SAFETY_MS = 5 * 60_000;

@Injectable()
export class PathaoCustomerHistoryService implements CustomerHistoryProvider {
  readonly courier = 'PATHAO' as const;
  private token: { key: string; value: string; expiresAt: number } | null = null;

  async testConnection(
    credentials: CourierCredentials,
    urls: CourierUrls = DEFAULT_COURIER_URLS.PATHAO,
  ): Promise<void> {
    this.token = null;
    await this.accessToken(credentials, urls);
  }

  async lookup(
    phone: string,
    credentials: CourierCredentials,
    urls: CourierUrls = DEFAULT_COURIER_URLS.PATHAO,
  ): Promise<CourierLookupResult> {
    const ask = async () =>
      this.requestHistory(phone, await this.accessToken(credentials, urls), urls);
    let reply = await ask();
    if (reply.status === 401) {
      // The token may have been revoked early: get a new one, once.
      this.token = null;
      reply = await ask();
    }
    const { status, json } = reply;
    if (status === 401 || status === 403 || status === 404) {
      throw new CourierApiError(
        'NOT_PERMITTED',
        'Pathao accepted your keys but does not allow customer history for this account. Ask Pathao merchant support to enable it.',
      );
    }
    if (status === 429) {
      throw new CourierApiError('RATE_LIMITED', 'The Pathao lookup limit has been reached.');
    }
    if (status !== 200 || !json || json.type === 'error') {
      throw new CourierApiError('BAD_RESPONSE', 'Pathao sent an answer we could not read.');
    }
    return parsePathaoSuccess(json);
  }

  private requestHistory(phone: string, token: string, urls: CourierUrls): Promise<CourierReply> {
    return courierFetch({
      courier: 'Pathao',
      url: `${urls.historyBaseUrl}${HISTORY_PATH}`,
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: { phone },
    });
  }

  private async accessToken(credentials: CourierCredentials, urls: CourierUrls): Promise<string> {
    const key = createHash('sha256')
      .update(`${urls.baseUrl}\n${credentials.clientId}\n${credentials.clientSecret}`)
      .digest('hex');
    if (this.token?.key === key && this.token.expiresAt > Date.now()) {
      return this.token.value;
    }
    const { status, json } = await courierFetch({
      courier: 'Pathao',
      url: `${urls.baseUrl}${LOGIN_PATH}`,
      method: 'POST',
      body: { client_id: credentials.clientId, client_secret: credentials.clientSecret },
    });
    if (status === 429) {
      throw new CourierApiError('RATE_LIMITED', 'Pathao is limiting requests right now.');
    }
    // Pathao answers 400, not 401, for wrong keys.
    if (status === 400 || status === 401 || status === 403) {
      throw new CourierApiError('AUTH', 'Pathao rejected the client ID or client secret.');
    }
    const value = json?.access_token;
    if (status !== 200 || typeof value !== 'string' || !value) {
      throw new CourierApiError('BAD_RESPONSE', 'Pathao sent an answer we could not read.');
    }
    const seconds = Number(json?.expires_in) || 3600;
    this.token = { key, value, expiresAt: Date.now() + seconds * 1000 - TOKEN_SAFETY_MS };
    return value;
  }
}

/**
 * Two shapes are known: counts under data.customer, and the newer "v2" with
 * success_rate + customer_rating and `show_count: false`.
 */
export function parsePathaoSuccess(json: Record<string, unknown>): CourierLookupResult {
  const data = json.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new CourierApiError('BAD_RESPONSE', 'Pathao sent an answer we could not read.');
  }
  const outer = data as Record<string, unknown>;
  const customer =
    outer.customer && typeof outer.customer === 'object'
      ? (outer.customer as Record<string, unknown>)
      : outer;

  // With show_count false any counts in the reply are placeholders.
  const counted = outer.show_count !== false;
  const total = counted ? toCount(customer.total_delivery ?? customer.total) : null;
  const delivered = counted ? toCount(customer.successful_delivery ?? customer.success) : null;
  const validCounts = total !== null && delivered !== null && delivered <= total;
  const returned = validCounts ? total - delivered : null;

  const rating = toText(outer.customer_rating ?? customer.customer_rating);
  const reported = toPercent(outer.success_rate ?? customer.success_rate);
  const isNew = rating === 'new_customer';
  if (!validCounts && reported === null && !rating) {
    throw new CourierApiError('BAD_RESPONSE', 'Pathao sent an answer we could not read.');
  }

  // A bare 0 without a rating or parcels is "nothing known", not a 0% customer.
  const trusted =
    reported !== null && !isNew && (reported > 0 || !!rating || (validCounts && total > 0));
  const successRate =
    validCounts && total === 0
      ? null
      : trusted
        ? reported
        : rateFromCounts(validCounts ? delivered : null, returned);

  return {
    // A rating without a percentage (e.g. "good_customer") is still history.
    hasHistory: successRate !== null || (!!rating && !isNew),
    stats: {
      totalParcels: validCounts ? total : null,
      deliveredParcels: validCounts ? delivered : null,
      returnedParcels: returned,
      successRate,
      volumeRange: null,
      riskLevel: toText(outer.risk_level),
      riskScore: null,
      customerRating: rating,
      fraudReports: null,
      cancellationRate: null,
      fraudCategories: null,
    },
  };
}
