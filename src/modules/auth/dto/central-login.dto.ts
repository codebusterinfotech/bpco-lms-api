// src/modules/auth/dto/central-login.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CentralLoginDto {
  @ApiProperty({ example: 'user@example.com', maxLength: 255 })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: 'Admin@12345', minLength: 1, maxLength: 72 })
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password: string;

  @ApiProperty({
    required: false,
    description:
      'reCAPTCHA v3 token. Only needed once the API answers AUTH_CAPTCHA_REQUIRED, ' +
      'which happens after repeated failures from this address or IP.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  captchaToken?: string;
}
