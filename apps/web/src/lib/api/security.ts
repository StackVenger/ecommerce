import { apiClient } from './client';

// ──────────────────────────────────────────────────────────
// Settings
// ──────────────────────────────────────────────────────────

export type LimitSubject = 'phone' | 'ip' | 'device' | 'email';
export type RiskAction = 'ALLOW' | 'VERIFY' | 'REVIEW' | 'RESTRICT';
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface RateLimitRule {
  id: string;
  subject: LimitSubject;
  enabled: boolean;
  maxOrders: number;
  windowMinutes: number;
  cooldownMinutes: number;
  action: 'BLOCK' | 'VERIFY';
}

export type RiskRuleKey =
  | 'phoneOrders'
  | 'ipOrders'
  | 'devicePhones'
  | 'deviceEmails'
  | 'duplicateAttempts'
  | 'refusedDeliveries'
  | 'addressCustomers'
  | 'captchaFailures';

export interface RiskRule {
  enabled: boolean;
  points: number;
  threshold: number;
  windowHours: number;
}

export interface SecurityConfig {
  rateLimits: RateLimitRule[];
  trustedIps: string[];
  duplicates: {
    enabled: boolean;
    windowMinutes: number;
    action: 'ALLOW' | 'FLAG' | 'BLOCK';
    matchPhone: boolean;
    matchEmail: boolean;
    matchAddress: boolean;
    matchProducts: boolean;
  };
  captcha: {
    enabled: boolean;
    siteKey: string;
    onSuspicious: boolean;
    afterFailures: boolean;
    failureThreshold: number;
    failureWindowMinutes: number;
  };
  risk: {
    rules: Record<RiskRuleKey, RiskRule>;
    thresholds: { medium: number; high: number; critical: number };
    actions: Record<RiskLevel, RiskAction>;
    restrictionMinutes: number;
  };
  logRetentionDays: number;
}

export interface SecuritySettings {
  config: SecurityConfig;
  hasTurnstileSecret: boolean;
  updatedAt: string | null;
}

// ──────────────────────────────────────────────────────────
// Monitoring
// ──────────────────────────────────────────────────────────

export type ReviewStatus = 'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'REJECTED';

export type SecurityEventType =
  | 'RATE_LIMIT'
  | 'DUPLICATE_ORDER'
  | 'CAPTCHA_FAILED'
  | 'SUSPICIOUS_ORDER'
  | 'TEMPORARY_RESTRICTION'
  | 'BLACKLIST_BLOCK'
  | 'BLACKLIST_CHANGE'
  | 'SETTINGS_CHANGE'
  | 'REVIEW_DECISION';

export interface OrderAssessment {
  orderId: string;
  phone: string;
  contactPhone: string | null;
  email: string | null;
  ipAddress: string | null;
  deviceId: string | null;
  userAgent: string | null;
  score: number;
  level: RiskLevel;
  reasons: Array<{ rule: RiskRuleKey; points: number; detail: string }>;
  captchaPassed: boolean;
  reviewStatus: ReviewStatus;
  reviewNote: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface AssessedOrder extends OrderAssessment {
  id: string;
  orderNumber: string;
  orderStatus: string;
  customerName: string;
  total: number;
}

export interface SecurityEvent {
  id: string;
  type: SecurityEventType;
  reason: string;
  blocked: boolean;
  orderId: string | null;
  orderNumber: string | null;
  phone: string | null;
  email: string | null;
  ipAddress: string | null;
  deviceId: string | null;
  riskScore: number | null;
  riskLevel: RiskLevel | null;
  actorName: string | null;
  createdAt: string;
}

export interface SecurityDevice {
  deviceId: string;
  orders: number;
  phones: string[];
  emails: string[];
  ips: string[];
  userAgent: string | null;
  lastAt: string;
}

export interface SecurityOverview {
  stats: {
    suspiciousOrders: number;
    blockedOrders: number;
    awaitingReview: number;
    highRiskOrders: number;
    repeatedAttempts: number;
  };
  topIps: Array<{ value: string; count: number; lastAt: string }>;
  topPhones: Array<{ value: string; count: number; lastAt: string }>;
  trend: Array<{ day: string; blocked: number; flagged: number }>;
}

export type BlacklistType = 'PHONE' | 'IP' | 'DEVICE';

export interface BlacklistEntry {
  id: string;
  type: BlacklistType;
  value: string;
  reason: string;
  automatic: boolean;
  isActive: boolean;
  inForce: boolean;
  expiresAt: string | null;
  createdByName: string | null;
  updatedAt: string;
}

export interface BlacklistChange {
  id: string;
  type: BlacklistType;
  value: string;
  action: 'ADDED' | 'UPDATED' | 'REMOVED';
  reason: string | null;
  expiresAt: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface Paged<T> {
  items: T[];
  pagination: { total: number; page: number; limit: number; pages: number };
}

export type SecurityQuery = Record<string, string | number | undefined>;

/** Empty filters are left out: the API refuses blank values. */
const clean = (query: SecurityQuery) =>
  Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== ''));

const get = async <T>(path: string, query: SecurityQuery = {}): Promise<T> => {
  const { data } = await apiClient.get(`/admin/security${path}`, { params: clean(query) });
  return data.data;
};

export const getSecuritySettings = () => get<SecuritySettings>('/settings');
export const getSecurityOverview = (q: SecurityQuery) => get<SecurityOverview>('/overview', q);
export const getAssessedOrders = (q: SecurityQuery) => get<Paged<AssessedOrder>>('/orders', q);
export const getOrderAssessment = (id: string) => get<OrderAssessment | null>(`/orders/${id}`);
export const getSecurityEvents = (q: SecurityQuery) => get<Paged<SecurityEvent>>('/events', q);
export const getSecurityDevices = (q: SecurityQuery) => get<Paged<SecurityDevice>>('/devices', q);
export const getBlacklist = (q: SecurityQuery) => get<Paged<BlacklistEntry>>('/blacklist', q);
export const getBlacklistHistory = (q: SecurityQuery) =>
  get<Paged<BlacklistChange>>('/blacklist/history', q);

export async function updateSecuritySettings(
  body: Partial<SecurityConfig> & { turnstileSecret?: string },
): Promise<SecuritySettings> {
  const { data } = await apiClient.put('/admin/security/settings', body);
  return data.data;
}

export async function testCaptchaKeys(): Promise<{ ok: boolean; message: string }> {
  const { data } = await apiClient.post('/admin/security/settings/test-captcha');
  return data.data;
}

export async function reviewOrder(
  orderId: string,
  decision: 'APPROVED' | 'REJECTED',
): Promise<OrderAssessment> {
  const { data } = await apiClient.patch(`/admin/security/orders/${orderId}/review`, { decision });
  return data.data;
}

export async function addToBlacklist(body: {
  type: BlacklistType;
  value: string;
  reason: string;
  expiresAt?: string | null;
}): Promise<void> {
  await apiClient.post('/admin/security/blacklist', body);
}

export async function updateBlacklistEntry(
  id: string,
  body: { reason?: string; expiresAt?: string | null },
): Promise<void> {
  await apiClient.patch(`/admin/security/blacklist/${id}`, body);
}

export async function removeFromBlacklist(id: string): Promise<void> {
  await apiClient.delete(`/admin/security/blacklist/${id}`);
}

// ──────────────────────────────────────────────────────────
// Checkout
// ──────────────────────────────────────────────────────────

/** The public CAPTCHA key, or null when it is off. Also gives this browser its device cookie. */
export async function getCheckoutSecurity(): Promise<{ siteKey: string | null }> {
  const { data } = await apiClient.get('/checkout/security');
  return data.data;
}
