// src/modules/auth/dto/two-factor.dto.ts
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class EnableTwoFactorDto {
  @ApiProperty({ example: '123456', description: 'Current 6-digit code from the authenticator app' })
  @IsString()
  @Matches(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code from your authenticator app.' })
  code: string;
}

export class VerifyTwoFactorDto {
  @ApiProperty({ description: 'Challenge token returned by /auth/login' })
  @IsString()
  @MaxLength(200)
  challengeToken: string;

  @ApiProperty({
    example: '123456',
    description: 'A 6-digit authenticator code, or one of the recovery codes',
  })
  @IsString()
  @MinLength(6)
  @MaxLength(20)
  code: string;

  @ApiPropertyOptional({ description: 'Trust this browser for this workspace (skips the code for 30 days)' })
  @IsOptional()
  @IsBoolean()
  trustDevice?: boolean;
}

/** Self-serve reset, step 1: prove the password (lost phone + lost backup codes). */
export class RequestTwoFactorResetDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password: string;

  @ApiPropertyOptional({
    description: 'reCAPTCHA v3 token. Only needed once the API answers AUTH_CAPTCHA_REQUIRED, after repeated failures (SEC50).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  captchaToken?: string;
}

/** Self-serve reset, step 2: the 6-digit code from the email. */
export class ConfirmTwoFactorResetDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Matches(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code from the email.' })
  code: string;
}

/** Cancel a scheduled reset with the token from the email link. */
export class CancelTwoFactorResetDto {
  @ApiProperty()
  @IsString()
  @MinLength(10)
  @MaxLength(200)
  token: string;
}

/** SEC54 (DEC-71): the current password; left out only by an account with none (Google only). */
export class SetupTwoFactorDto {
  @ApiPropertyOptional({ description: 'Current account password (not needed for a Google-only account)' })
  @IsOptional()
  @IsString()
  @MaxLength(72)
  password?: string;
}

export class DisableTwoFactorDto {
  @ApiProperty({ description: 'Current account password' })
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password: string;
}
