import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** Blank or missing keys keep the saved ones. */
export class UpdateCourierDto {
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  cacheHours?: number;

  /** API addresses; empty = back to the built-in one. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  baseUrl?: string;

  /** Pathao only. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  historyBaseUrl?: string;

  // Pathao
  @IsOptional()
  @IsString()
  @MaxLength(500)
  clientId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  clientSecret?: string;

  // Steadfast
  @IsOptional()
  @IsString()
  @MaxLength(500)
  apiKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  secretKey?: string;
}
