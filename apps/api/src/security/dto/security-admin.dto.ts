import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BLACKLIST_TYPES = ['PHONE', 'IP', 'DEVICE'];

export class PageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

/** Days are Bangladesh days (YYYY-MM-DD), both included. */
export class SecurityQueryDto extends PageQueryDto {
  @IsOptional()
  @Matches(DAY, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Matches(DAY, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  /** Order number (or part of it) or order id. */
  @IsOptional()
  @IsString()
  @MaxLength(50)
  order?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  ip?: string;

  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'])
  level?: string;

  @IsOptional()
  @IsIn(['NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED'])
  review?: string;

  @IsOptional()
  @IsIn([
    'RATE_LIMIT',
    'DUPLICATE_ORDER',
    'CAPTCHA_FAILED',
    'SUSPICIOUS_ORDER',
    'TEMPORARY_RESTRICTION',
    'BLACKLIST_BLOCK',
    'BLACKLIST_CHANGE',
    'SETTINGS_CHANGE',
    'REVIEW_DECISION',
  ])
  type?: string;
}

export class ReviewOrderDto {
  @IsIn(['APPROVED', 'REJECTED'])
  decision: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class BlacklistQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(BLACKLIST_TYPES)
  type?: string;

  @IsOptional()
  @IsIn(['active', 'ended'])
  status?: 'active' | 'ended';

  @IsOptional()
  @IsString()
  @MaxLength(50)
  search?: string;
}

export class AddBlacklistDto {
  @IsIn(BLACKLIST_TYPES)
  type: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  value: string;

  @IsString()
  @IsNotEmpty({ message: 'Give a reason' })
  @Matches(/\S/, { message: 'Give a reason' })
  @MaxLength(300)
  reason: string;

  /** Leave out (or null) for a permanent restriction. */
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsISO8601()
  expiresAt?: string | null;
}

export class UpdateBlacklistDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;

  /** null makes the restriction permanent; left out keeps the end date. */
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsISO8601()
  expiresAt?: string | null;
}
