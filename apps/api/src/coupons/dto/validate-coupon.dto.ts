import { IsNotEmpty, IsNumber, IsString, MaxLength, Min } from 'class-validator';

/** Body of POST /coupons/validate. */
export class ValidateCouponDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  code!: string;

  @IsNumber()
  @Min(0)
  orderAmount!: number;
}
