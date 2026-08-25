// src/modules/auth/dto/two-factor.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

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
}

export class DisableTwoFactorDto {
  @ApiProperty({ description: 'Current account password' })
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password: string;
}
