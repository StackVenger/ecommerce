import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export enum ReviewStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export class ModerateReviewDto {
  @IsEnum(ReviewStatus)
  status: ReviewStatus;

  @IsOptional()
  @IsString()
  adminNote?: string;
}

export class AdminReviewQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  productId?: string;

  @IsOptional()
  page?: string;

  @IsOptional()
  limit?: string;
}

export class AdminReviewResponseDto {
  /** The store's reply; an empty reply removes it. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(2000, { message: 'The reply can be at most 2000 characters' })
  response!: string;
}
