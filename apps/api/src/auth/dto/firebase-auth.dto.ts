import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class FirebaseAuthDto {
  @IsString()
  @IsNotEmpty({ message: 'Firebase ID token is required' })
  @MaxLength(8192)
  idToken!: string;

  /** Password sign-ins: 7 days when true, else 1 day. */
  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;
}
