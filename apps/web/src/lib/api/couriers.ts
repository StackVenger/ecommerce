import { apiClient } from './client';

export type CourierName = 'PATHAO' | 'STEADFAST';
export type DeliveryLevel = 'high' | 'medium' | 'low';

export const COURIER_LABELS: Record<CourierName, string> = {
  PATHAO: 'Pathao',
  STEADFAST: 'Steadfast',
};

/** The couriers' own logo marks. */
export const COURIER_LOGOS: Record<CourierName, string> = {
  PATHAO: '/couriers/pathao.png',
  STEADFAST: '/couriers/steadfast.png',
};

/** One customer's record at one courier. Null figures were not given by the courier. */
export interface CourierHistory {
  courier: CourierName;
  status: 'ok' | 'no_history' | 'unavailable' | 'not_checked' | 'off';
  /** Keys are saved. With status off: connected, but not switched on. */
  hasKeys: boolean;
  successRate: number | null;
  cancellationRate: number | null;
  level: DeliveryLevel | null;
  totalParcels: number | null;
  deliveredParcels: number | null;
  returnedParcels: number | null;
  /** The fewest parcels it can be, when the courier only says "10+". */
  leastParcels: { total: number; delivered: number; returned: number } | null;
  volumeRange: string | null;
  riskLevel: string | null;
  riskScore: number | null;
  customerRating: string | null;
  fraudReports: number | null;
  /** What the reports were about; may add up to less than fraudReports. */
  fraudCategories: Record<string, number> | null;
  lastCheckedAt: string | null;
  error: string | null;
}

export interface OverallDeliveryRate {
  rate: number | null;
  level: DeliveryLevel | null;
  basis: 'counts' | 'single' | 'lowest' | null;
}

export interface DeliveryOverview {
  phone: string | null;
  couriers: CourierHistory[];
  overall: OverallDeliveryRate;
}

export interface CourierRefreshOutcome {
  courier: CourierName;
  result: 'updated' | 'no_history' | 'recent' | 'failed' | 'off';
  message: string | null;
}

export interface CourierConfig {
  courier: CourierName;
  isEnabled: boolean;
  hasCredentials: boolean;
  maskedKeys: Record<string, string>;
  connectionStatus: 'NOT_TESTED' | 'CONNECTED' | 'FAILED';
  connectionMessage: string | null;
  lastTestedAt: string | null;
  /** API addresses, and the built-in one of each. */
  baseUrls: { field: 'baseUrl' | 'historyBaseUrl'; value: string; standard: string }[];
  cacheHours: number;
  cooldownUntil: string | null;
  lastLookup: {
    requestStatus: 'SUCCESS' | 'NO_HISTORY' | 'FAILED';
    errorMessage: string | null;
    createdAt: string;
  } | null;
}

export interface CourierSummary {
  anyEnabled: boolean;
  customersChecked: number;
  high: number;
  medium: number;
  low: number;
  unavailable: number;
  pathaoLookups: number;
  steadfastLookups: number;
}

/** Asking two couriers can take longer than the usual 15 seconds. */
const COURIER_TIMEOUT = 55_000;

export async function getCourierConfigs(): Promise<CourierConfig[]> {
  const { data } = await apiClient.get('/admin/couriers');
  return data.data;
}

export async function updateCourierConfig(
  courier: CourierName,
  body: Record<string, string | number | boolean>,
): Promise<CourierConfig> {
  const { data } = await apiClient.put(`/admin/couriers/${courier}`, body, {
    timeout: COURIER_TIMEOUT,
  });
  return data.data;
}

export async function testCourierConnection(courier: CourierName): Promise<CourierConfig> {
  const { data } = await apiClient.post(`/admin/couriers/${courier}/test`, undefined, {
    timeout: COURIER_TIMEOUT,
  });
  return data.data;
}

export async function getOrderCourierHistory(orderId: string): Promise<DeliveryOverview> {
  const { data } = await apiClient.get(`/admin/orders/${orderId}/courier-history`);
  return data.data;
}

export async function refreshOrderCourierHistory(
  orderId: string,
): Promise<{ outcomes: CourierRefreshOutcome[]; overview: DeliveryOverview }> {
  const { data } = await apiClient.post(
    `/admin/orders/${orderId}/courier-history/refresh`,
    undefined,
    { timeout: COURIER_TIMEOUT },
  );
  return data.data;
}

export async function getCourierSummary(): Promise<CourierSummary> {
  const { data } = await apiClient.get('/admin/dashboard/courier-history');
  return data.data;
}
