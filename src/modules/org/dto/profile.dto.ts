// src/modules/org/dto/profile.dto.ts
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/** PATCH /invites/{token}/accept body. */
export class AcceptInviteDto {
  /**
   * Optional. The invited user already has a name — the admin set it when
   * issuing the invite, and the accept screen greets them by it — so the form
   * only collects a password. Requiring it here made the documented flow
   * impossible: the UI's `{ password }` body was rejected as invalid.
   */
  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  @ApiProperty({ minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
    message: 'Password must include at least one letter and one number',
  })
  password: string;
}

/** PATCH /me — learner self-edit (whitelist enforced in the controller). */
export class UpdateMeDto {
  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ maxLength: 255, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  designation?: string | null;

  @ApiPropertyOptional({ maxLength: 100, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  employeeId?: string | null;

  @ApiPropertyOptional({ maxLength: 20, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  mobile?: string | null;
}

/** POST /me/change-password body. */
export class ChangePasswordDto {
  @ApiProperty({ maxLength: 72 })
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  currentPassword: string;

  @ApiProperty({ minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
    message: 'Password must include at least one letter and one number',
  })
  newPassword: string;
}

/** POST /me/password-change/request — how to deliver the change: link or OTP. */
export class RequestPasswordChangeDto {
  @ApiProperty({ enum: ['link', 'otp'], default: 'link' })
  @IsIn(['link', 'otp'])
  method: 'link' | 'otp';
}

/** POST /me/password-change/confirm-otp — redeem the emailed code. */
export class ConfirmPasswordOtpDto {
  @ApiProperty({ example: '123456', description: '6-digit code from the email' })
  @IsString()
  @Matches(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code from the email.' })
  otp: string;

  @ApiProperty({ example: 'NewPass123', description: 'min 8 chars, ≥1 letter, ≥1 number', maxLength: 72 })
  @IsString()
  @MaxLength(72)
  newPassword: string;
}
