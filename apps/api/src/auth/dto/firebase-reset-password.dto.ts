import { IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class FirebaseResetPasswordDto {
  /** The code from the link in Firebase's password reset email. */
  @IsString()
  @IsNotEmpty({ message: 'Reset code is required' })
  @MaxLength(512)
  code!: string;

  @IsString()
  @IsNotEmpty({ message: 'New password is required' })
  @MinLength(8, { message: 'Password must be at least 8 characters long' })
  @MaxLength(128, { message: 'Password must not exceed 128 characters' })
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, {
    message:
      'Password must contain at least one uppercase letter, one lowercase letter, and one number',
  })
  newPassword!: string;
}
