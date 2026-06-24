// src/modules/auth/dto/reset-password.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @ApiProperty({ description: 'Reset token from the email link (?token=...)' })
  @IsString()
  @MinLength(1)
  token: string;

  @ApiProperty({
    example: 'NewPass123',
    description: 'min 8 chars, ≥1 letter, ≥1 number',
    maxLength: 72,
  })
  @IsString()
  @MaxLength(72)
  newPassword: string;
}
