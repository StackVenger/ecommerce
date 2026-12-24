import axios, { type AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';

import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  parseDurationToSeconds,
  setTokens,
} from '../auth/tokens';

import type { ApiError, ApiResponse } from '@ecommerce/types';

// ──────────────────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────────────────

const API_BASE_URL = (() => {
  const base = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
  return base.endsWith('/api/v1') ? base : `${base}/api/v1`;
})();

const REQUEST_TIMEOUT = 15_000; // 15 seconds

/** Access token lifetime when the API doesn't say. */
const ACCESS_TOKEN_SECONDS = 15 * 60;

// ──────────────────────────────────────────────────────────
// Axios instance
// ──────────────────────────────────────────────────────────

export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: REQUEST_TIMEOUT,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
  withCredentials: true,
});

// ──────────────────────────────────────────────────────────
// Renewing the login
// ──────────────────────────────────────────────────────────

/** Sign-in calls: a 401 here means a wrong password, not an expired login. */
const SIGN_IN_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/firebase',
  '/auth/google',
  '/auth/facebook',
  '/auth/phone',
  '/auth/forgot-password',
  '/auth/reset-password',
];

function isSignInCall(url: string | undefined): boolean {
  // This one is made by someone signed in.
  if (url === '/auth/firebase/password-added') {
    return false;
  }
  return SIGN_IN_PATHS.some((path) => url?.startsWith(path));
}

let renewal: Promise<string | null> | null = null;

/**
 * Get a new access token with the refresh token. Resolves to `null` when the
 * visitor is signed out (no refresh token, or the server refused it). Throws
 * when the server couldn't be asked: the login is kept, so a dropped
 * connection never signs anyone out. Calls made at the same time share one
 * request.
 */
export function renewSession(): Promise<string | null> {
  renewal ??= requestRenewal().finally(() => {
    renewal = null;
  });
  return renewal;
}

async function requestRenewal(): Promise<string | null> {
  const sent = getRefreshToken();
  if (!sent) {
    return null;
  }
  try {
    const { data } = await axios.post<
      ApiResponse<{
        accessToken: string;
        refreshToken: string;
        expiresIn?: number;
        refreshExpiresIn?: string;
      }>
    >(`${API_BASE_URL}/auth/refresh`, { refreshToken: sent }, { timeout: REQUEST_TIMEOUT });
    // Signed out, or signed in again, while this was under way: leave that be.
    if (getRefreshToken() !== sent) {
      return getAccessToken();
    }
    const { accessToken, refreshToken, expiresIn, refreshExpiresIn } = data.data;
    setTokens(
      accessToken,
      refreshToken,
      expiresIn ?? ACCESS_TOKEN_SECONDS,
      parseDurationToSeconds(refreshExpiresIn),
    );
    return accessToken;
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    if (status !== 400 && status !== 401 && status !== 403) {
      throw normalizeError(error as AxiosError<ApiError>);
    }
    // Another tab may have renewed it in the meantime.
    if (getRefreshToken() !== sent) {
      return getAccessToken();
    }
    clearTokens();
    return null;
  }
}

// ──────────────────────────────────────────────────────────
// Request interceptor — attach access token
// ──────────────────────────────────────────────────────────

apiClient.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  let token = getAccessToken();
  // Without this, the first calls after a long break would go out as a guest.
  if (!token && getRefreshToken() && !isSignInCall(config.url)) {
    token = await renewSession();
  }
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ──────────────────────────────────────────────────────────
// Response interceptor — on 401, renew the login once and retry
// ──────────────────────────────────────────────────────────

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiError> | ApiClientError) => {
    // Already ours: the request interceptor couldn't renew the login.
    if (error instanceof ApiClientError) {
      return Promise.reject(error);
    }
    const request = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;

    if (error.response?.status !== 401 || !request || request._retry || isSignInCall(request.url)) {
      return Promise.reject(normalizeError(error));
    }

    request._retry = true;
    const token = await renewSession();
    if (!token) {
      clearTokens();
      redirectToLogin();
      return Promise.reject(normalizeError(error));
    }
    request.headers.Authorization = `Bearer ${token}`;
    return apiClient(request);
  },
);

// ──────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────

/**
 * Normalize an Axios error into a consistent shape that callers can
 * inspect without coupling to Axios internals.
 *
 * Tolerates three response shapes:
 *   - { error: { code, message, details } }  (typed ApiError envelope)
 *   - { message, error, statusCode, errorCode?, details? }  (NestJS / global filter)
 *   - { message: string[], error, statusCode }  (NestJS class-validator)
 */
function normalizeError(error: AxiosError<ApiError>): ApiClientError {
  if (error.response) {
    const body = error.response.data as
      | (ApiError & {
          message?: string | string[];
          errorCode?: string;
          details?: Record<string, string[]>;
        })
      | undefined;

    const nestedMessage = typeof body?.error === 'object' ? body.error?.message : undefined;
    const flatMessage = (body as { message?: string | string[] } | undefined)?.message;
    const message =
      nestedMessage ??
      (Array.isArray(flatMessage) ? flatMessage.join(', ') : flatMessage) ??
      error.message;

    const code =
      (typeof body?.error === 'object' ? body.error?.code : undefined) ??
      body?.errorCode ??
      'UNKNOWN_ERROR';

    const details =
      (typeof body?.error === 'object' ? body.error?.details : undefined) ?? body?.details;

    return new ApiClientError(message, error.response.status, code, details);
  }

  if (error.request) {
    return new ApiClientError(
      'No response received from server. Please check your connection.',
      0,
      'NETWORK_ERROR',
    );
  }

  return new ApiClientError(error.message, 0, 'REQUEST_ERROR');
}

/**
 * Redirect to the login page (client-side only).
 */
function redirectToLogin() {
  if (typeof window !== 'undefined') {
    const currentPath = window.location.pathname;
    if (currentPath !== '/login') {
      window.location.href = `/login?redirect=${encodeURIComponent(
        currentPath + window.location.search,
      )}`;
    }
  }
}

// ──────────────────────────────────────────────────────────
// Custom Error class
// ──────────────────────────────────────────────────────────

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }

  /** True when the server couldn't be reached at all. */
  get isNetworkError(): boolean {
    return this.code === 'NETWORK_ERROR';
  }

  /** True for 4xx status codes. */
  get isClientError(): boolean {
    return this.status >= 400 && this.status < 500;
  }

  /** True for 5xx status codes. */
  get isServerError(): boolean {
    return this.status >= 500;
  }
}
