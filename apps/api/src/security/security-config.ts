import { SecurityRiskLevel } from '@prisma/client';

export type LimitSubject = 'phone' | 'ip' | 'device' | 'email';
export const LIMIT_SUBJECTS: LimitSubject[] = ['phone', 'ip', 'device', 'email'];

/** BLOCK refuses the order; VERIFY asks for the CAPTCHA (or a manual review without one). */
export type LimitAction = 'BLOCK' | 'VERIFY';
export type DuplicateAction = 'ALLOW' | 'FLAG' | 'BLOCK';
export type RiskAction = 'ALLOW' | 'VERIFY' | 'REVIEW' | 'RESTRICT';

export interface RateLimitRule {
  id: string;
  subject: LimitSubject;
  enabled: boolean;
  maxOrders: number;
  windowMinutes: number;
  /** Pause after the limit is reached; 0 = only until the window moves on. */
  cooldownMinutes: number;
  action: LimitAction;
}

export const RISK_RULE_KEYS = [
  'phoneOrders',
  'ipOrders',
  'devicePhones',
  'deviceEmails',
  'duplicateAttempts',
  'refusedDeliveries',
  'addressCustomers',
  'captchaFailures',
] as const;
export type RiskRuleKey = (typeof RISK_RULE_KEYS)[number];

export interface RiskRule {
  enabled: boolean;
  points: number;
  /** The rule applies from this count on, the current order included. */
  threshold: number;
  windowHours: number;
}

export interface SecurityConfig {
  rateLimits: RateLimitRule[];
  /** Shared networks (office, campus) that IP limits and IP risk skip. */
  trustedIps: string[];
  duplicates: {
    enabled: boolean;
    windowMinutes: number;
    action: DuplicateAction;
    matchPhone: boolean;
    matchEmail: boolean;
    matchAddress: boolean;
    /** Off: any second order from the same customer counts, whatever is in it. */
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
    /** Lowest score of each level; below medium is low. */
    thresholds: { medium: number; high: number; critical: number };
    actions: Record<SecurityRiskLevel, RiskAction>;
    /** How long a RESTRICT decision blocks the phone and device. */
    restrictionMinutes: number;
  };
  logRetentionDays: number;
}

/** The longest window or cooldown an admin can set. */
export const MAX_WINDOW_MINUTES = 24 * 60;

const limit = (
  id: string,
  subject: LimitSubject,
  maxOrders: number,
  windowMinutes: number,
  cooldownMinutes: number,
): RateLimitRule => ({
  id,
  subject,
  enabled: true,
  maxOrders,
  windowMinutes,
  cooldownMinutes,
  action: 'BLOCK',
});

const rule = (
  points: number,
  threshold: number,
  windowHours: number,
  enabled = true,
): RiskRule => ({ enabled, points, threshold, windowHours });

export const DEFAULT_SECURITY_CONFIG: SecurityConfig = {
  rateLimits: [
    limit('phone-short', 'phone', 2, 5, 10),
    limit('phone-hour', 'phone', 5, 60, 30),
    limit('ip', 'ip', 5, 10, 10),
    limit('device', 'device', 5, 10, 10),
    limit('email', 'email', 3, 10, 10),
  ],
  trustedIps: [],
  duplicates: {
    enabled: true,
    windowMinutes: 30,
    action: 'FLAG',
    matchPhone: true,
    matchEmail: true,
    matchAddress: true,
    matchProducts: true,
  },
  captcha: {
    enabled: false,
    siteKey: '',
    onSuspicious: true,
    afterFailures: true,
    failureThreshold: 3,
    failureWindowMinutes: 15,
  },
  risk: {
    rules: {
      phoneOrders: rule(30, 2, 24),
      // Mobile networks put many customers behind one address, so IP needs more orders.
      ipOrders: rule(15, 3, 24),
      devicePhones: rule(20, 2, 24),
      // Off at first: a family sharing one phone or computer would trigger it.
      deviceEmails: rule(15, 2, 24, false),
      duplicateAttempts: rule(20, 2, 24),
      refusedDeliveries: rule(25, 1, 24 * 365),
      addressCustomers: rule(15, 2, 24 * 30),
      captchaFailures: rule(20, 1, 1),
    },
    thresholds: { medium: 30, high: 50, critical: 80 },
    actions: { LOW: 'ALLOW', MEDIUM: 'VERIFY', HIGH: 'REVIEW', CRITICAL: 'RESTRICT' },
    restrictionMinutes: 60,
  },
  logRetentionDays: 180,
};

/** Saved settings over the defaults, so a setting added later has a value. */
export function withDefaults(saved: unknown): SecurityConfig {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<SecurityConfig>;
  const d = DEFAULT_SECURITY_CONFIG;
  const rules = { ...d.risk.rules };
  for (const key of RISK_RULE_KEYS) {
    rules[key] = { ...d.risk.rules[key], ...s.risk?.rules?.[key] };
  }
  return {
    rateLimits: s.rateLimits ?? d.rateLimits,
    trustedIps: s.trustedIps ?? d.trustedIps,
    duplicates: { ...d.duplicates, ...s.duplicates },
    captcha: { ...d.captcha, ...s.captcha },
    risk: {
      rules,
      thresholds: { ...d.risk.thresholds, ...s.risk?.thresholds },
      actions: { ...d.risk.actions, ...s.risk?.actions },
      restrictionMinutes: s.risk?.restrictionMinutes ?? d.risk.restrictionMinutes,
    },
    logRetentionDays: s.logRetentionDays ?? d.logRetentionDays,
  };
}

/** "risk.thresholds.high: 50 → 60" for every setting that differs. */
export function describeChanges(before: SecurityConfig, after: SecurityConfig): string[] {
  const flat = (value: unknown, path: string, out: Map<string, string>) => {
    if (Array.isArray(value)) {
      if (value.every((v) => typeof v !== 'object')) {
        out.set(path, value.join(', ') || 'none');
      } else {
        value.forEach((v, i) => flat(v, `${path}.${(v as { id?: string }).id ?? i}`, out));
      }
    } else if (value && typeof value === 'object') {
      Object.entries(value).forEach(([k, v]) => flat(v, path ? `${path}.${k}` : k, out));
    } else {
      out.set(path, String(value));
    }
    return out;
  };
  const a = flat(before, '', new Map<string, string>());
  const b = flat(after, '', new Map<string, string>());
  return [...new Set([...a.keys(), ...b.keys()])]
    .filter((key) => a.get(key) !== b.get(key))
    .map((key) => `${key}: ${a.get(key) || 'not set'} → ${b.get(key) || 'not set'}`);
}
