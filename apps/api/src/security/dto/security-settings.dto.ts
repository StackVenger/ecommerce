import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import {
  DuplicateAction,
  LIMIT_SUBJECTS,
  LimitAction,
  LimitSubject,
  MAX_WINDOW_MINUTES,
  RiskAction,
} from '../security-config';

const RISK_ACTIONS = ['ALLOW', 'VERIFY', 'REVIEW', 'RESTRICT'];
const YEAR_HOURS = 24 * 365;

export class RateLimitRuleDto {
  @Matches(/^[a-z0-9-]{1,40}$/)
  id: string;

  @IsIn(LIMIT_SUBJECTS)
  subject: LimitSubject;

  @IsBoolean()
  enabled: boolean;

  @IsInt()
  @Min(1)
  @Max(1000)
  maxOrders: number;

  @IsInt()
  @Min(1)
  @Max(MAX_WINDOW_MINUTES)
  windowMinutes: number;

  @IsInt()
  @Min(0)
  @Max(MAX_WINDOW_MINUTES)
  cooldownMinutes: number;

  @IsIn(['BLOCK', 'VERIFY'])
  action: LimitAction;
}

export class DuplicateSettingsDto {
  @IsBoolean()
  enabled: boolean;

  @IsInt()
  @Min(1)
  @Max(MAX_WINDOW_MINUTES)
  windowMinutes: number;

  @IsIn(['ALLOW', 'FLAG', 'BLOCK'])
  action: DuplicateAction;

  @IsBoolean()
  matchPhone: boolean;

  @IsBoolean()
  matchEmail: boolean;

  @IsBoolean()
  matchAddress: boolean;

  @IsBoolean()
  matchProducts: boolean;
}

export class CaptchaSettingsDto {
  @IsBoolean()
  enabled: boolean;

  @Matches(/^[\w-]*$/, { message: 'The site key may only have letters, digits, - and _' })
  @MaxLength(100)
  siteKey: string;

  @IsBoolean()
  onSuspicious: boolean;

  @IsBoolean()
  afterFailures: boolean;

  @IsInt()
  @Min(1)
  @Max(50)
  failureThreshold: number;

  @IsInt()
  @Min(1)
  @Max(MAX_WINDOW_MINUTES)
  failureWindowMinutes: number;
}

export class RiskRuleDto {
  @IsBoolean()
  enabled: boolean;

  @IsInt()
  @Min(0)
  @Max(100)
  points: number;

  @IsInt()
  @Min(1)
  @Max(1000)
  threshold: number;

  @IsInt()
  @Min(1)
  @Max(YEAR_HOURS)
  windowHours: number;
}

export class RiskRulesDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => RiskRuleDto)
  phoneOrders: RiskRuleDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => RiskRuleDto)
  ipOrders: RiskRuleDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => RiskRuleDto)
  devicePhones: RiskRuleDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => RiskRuleDto)
  deviceEmails: RiskRuleDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => RiskRuleDto)
  duplicateAttempts: RiskRuleDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => RiskRuleDto)
  refusedDeliveries: RiskRuleDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => RiskRuleDto)
  addressCustomers: RiskRuleDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => RiskRuleDto)
  captchaFailures: RiskRuleDto;
}

export class RiskThresholdsDto {
  @IsInt()
  @Min(1)
  @Max(100)
  medium: number;

  @IsInt()
  @Min(1)
  @Max(100)
  high: number;

  @IsInt()
  @Min(1)
  @Max(100)
  critical: number;
}

export class RiskActionsDto {
  @IsIn(RISK_ACTIONS)
  LOW: RiskAction;

  @IsIn(RISK_ACTIONS)
  MEDIUM: RiskAction;

  @IsIn(RISK_ACTIONS)
  HIGH: RiskAction;

  @IsIn(RISK_ACTIONS)
  CRITICAL: RiskAction;
}

export class RiskSettingsDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => RiskRulesDto)
  rules: RiskRulesDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => RiskThresholdsDto)
  thresholds: RiskThresholdsDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => RiskActionsDto)
  actions: RiskActionsDto;

  @IsInt()
  @Min(0)
  @Max(30 * 24 * 60)
  restrictionMinutes: number;
}

/** Sections that are left out keep their saved values. */
export class UpdateSecuritySettingsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => RateLimitRuleDto)
  rateLimits?: RateLimitRuleDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  trustedIps?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => DuplicateSettingsDto)
  duplicates?: DuplicateSettingsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => CaptchaSettingsDto)
  captcha?: CaptchaSettingsDto;

  /** Blank keeps the saved key. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  turnstileSecret?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => RiskSettingsDto)
  risk?: RiskSettingsDto;

  @IsOptional()
  @IsInt()
  @Min(7)
  @Max(1095)
  logRetentionDays?: number;
}
