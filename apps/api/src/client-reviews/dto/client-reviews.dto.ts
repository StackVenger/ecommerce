import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** An uploaded image: a site path or an http(s) URL. */
const IMAGE_URL = /^(https?:\/\/|\/)[^\s"'<>]+$/;

export class CreateClientReviewDto {
  @IsString()
  @MaxLength(2048)
  @Matches(IMAGE_URL, { message: 'imageUrl must be an uploaded image URL' })
  imageUrl!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(trim)
  caption?: string;
}

export class UpdateClientReviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(trim)
  caption?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ReorderClientReviewsDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  ids!: string[];
}
