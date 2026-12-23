import { SecurityRiskLevel } from '@prisma/client';

import { RISK_RULE_KEYS, RiskRuleKey, SecurityConfig } from './security-config';

/** What the server counted for one order attempt, over each rule's own window. */
export type RiskFacts = Record<RiskRuleKey, number>;

export interface RiskReason {
  rule: RiskRuleKey;
  points: number;
  detail: string;
}

export interface RiskResult {
  score: number;
  level: SecurityRiskLevel;
  reasons: RiskReason[];
}

const DETAIL: Record<RiskRuleKey, (n: number) => string> = {
  phoneOrders: (n) => `${n} orders from the same phone number`,
  ipOrders: (n) => `${n} orders from the same IP address`,
  devicePhones: (n) => `${n} phone numbers used on the same device`,
  deviceEmails: (n) => `${n} email accounts used on the same device`,
  duplicateAttempts: (n) => `The same order was submitted ${n} times`,
  refusedDeliveries: (n) => `${n} earlier ${n === 1 ? 'delivery' : 'deliveries'} refused`,
  addressCustomers: (n) => `${n} customers use the same delivery address`,
  captchaFailures: (n) => `CAPTCHA failed ${n} ${n === 1 ? 'time' : 'times'}`,
};

export function levelFor(
  score: number,
  thresholds: SecurityConfig['risk']['thresholds'],
): SecurityRiskLevel {
  if (score >= thresholds.critical) {
    return 'CRITICAL';
  }
  if (score >= thresholds.high) {
    return 'HIGH';
  }
  return score >= thresholds.medium ? 'MEDIUM' : 'LOW';
}

export function scoreRisk(facts: RiskFacts, risk: SecurityConfig['risk']): RiskResult {
  const reasons = RISK_RULE_KEYS.filter((key) => {
    const rule = risk.rules[key];
    return rule.enabled && rule.points > 0 && facts[key] >= rule.threshold;
  }).map((key) => ({
    rule: key,
    points: risk.rules[key].points,
    detail: DETAIL[key](facts[key]),
  }));
  const score = Math.min(
    100,
    reasons.reduce((sum, r) => sum + r.points, 0),
  );
  return { score, level: levelFor(score, risk.thresholds), reasons };
}
