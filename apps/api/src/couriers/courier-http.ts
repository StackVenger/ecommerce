import { Agent } from 'undici';

import { CourierApiError } from './courier-types';
import { publicLookup } from './courier-urls';

export const COURIER_TIMEOUT_MS = 8_000;
const RETRY_DELAY_MS = 400;

/** Every courier connection goes through this: it only reaches public addresses. */
const publicOnly = new Agent({ connect: { lookup: publicLookup } });

export interface CourierRequest {
  courier: string;
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: unknown;
}

export interface CourierReply {
  status: number;
  json: Record<string, unknown> | null;
}

/**
 * One call to a courier API: 8 s timeout, one retry when the courier could not
 * be reached or answered 5xx. A 4xx is never retried: the answer would be the
 * same, and Steadfast locks an account out after repeated 401s.
 */
export async function courierFetch(req: CourierRequest): Promise<CourierReply> {
  for (let attempt = 1; ; attempt++) {
    let failure: CourierApiError;
    try {
      const res = await fetch(req.url, {
        method: req.method ?? 'GET',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...req.headers,
        },
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        // Keys must not follow a redirect to another host.
        redirect: 'error',
        signal: AbortSignal.timeout(COURIER_TIMEOUT_MS),
        dispatcher: publicOnly,
      } as RequestInit);
      if (res.status < 500) {
        const parsed: unknown = await res.json().catch(() => null);
        const json =
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
        return { status: res.status, json };
      }
      failure = new CourierApiError(
        'UNAVAILABLE',
        `${req.courier} is having problems right now (error ${res.status}).`,
      );
    } catch (err) {
      const timedOut = ['TimeoutError', 'AbortError'].includes((err as Error).name);
      failure = timedOut
        ? new CourierApiError('TIMEOUT', `${req.courier} took too long to answer.`)
        : new CourierApiError('UNAVAILABLE', `Could not reach ${req.courier}.`);
    }
    if (attempt >= 2) {
      throw failure;
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
}

/** A whole number of 0 or more, or null. */
export function toCount(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** A percentage from 0 to 100, or null. */
export function toPercent(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
}

export function toText(value: unknown, max = 60): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

/** Delivered / completed attempts x 100; null when nothing has completed. */
export function rateFromCounts(delivered: number | null, returned: number | null): number | null {
  if (delivered === null || returned === null || delivered + returned === 0) {
    return null;
  }
  return Math.round((delivered / (delivered + returned)) * 10_000) / 100;
}
