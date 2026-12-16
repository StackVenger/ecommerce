import {
  IsString,
  IsOptional,
  IsBoolean,
  IsDateString,
  IsNotEmpty,
  IsIn,
  Matches,
} from 'class-validator';

export const BANNER_POSITIONS = ['HERO', 'SIDEBAR', 'FOOTER', 'POPUP'] as const;
export type BannerPositionDto = (typeof BANNER_POSITIONS)[number];

export class CreateBannerDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsOptional()
  titleBn?: string;

  @IsString()
  @IsOptional()
  subtitle?: string;

  @IsString()
  @IsOptional()
  subtitleBn?: string;

  @IsString()
  @IsNotEmpty()
  image: string;

  @IsString()
  @IsOptional()
  imageMobile?: string;

  @IsString()
  @IsOptional()
  link?: string;

  /** Focus point of the image when it is cropped: "x% y%", each 0-100. */
  @IsOptional()
  @Matches(/^(100|[1-9]?\d)% (100|[1-9]?\d)%$/, {
    message: 'imagePosition must look like "50% 50%"',
  })
  imagePosition?: string;

  /** Focus point on phones, same format; empty = same as imagePosition. */
  @IsOptional()
  @Matches(/^(100|[1-9]?\d)% (100|[1-9]?\d)%$/, {
    message: 'mobileImagePosition must look like "50% 50%"',
  })
  mobileImagePosition?: string;

  @IsIn(BANNER_POSITIONS)
  @IsOptional()
  position?: BannerPositionDto;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsDateString()
  @IsOptional()
  startDate?: string;

  @IsDateString()
  @IsOptional()
  endDate?: string;

  @IsString()
  @IsOptional()
  buttonText?: string;

  @IsString()
  @IsOptional()
  buttonTextBn?: string;

  @IsString()
  @IsOptional()
  backgroundColor?: string;

  @IsString()
  @IsOptional()
  textColor?: string;
}
