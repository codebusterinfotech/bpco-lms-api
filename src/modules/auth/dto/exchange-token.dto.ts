// src/modules/auth/dto/exchange-token.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class ExchangeTokenDto {
  @ApiProperty({ description: 'Exchange token from the callback URL (?exchange=...)' })
  @IsString()
  @MinLength(1)
  exchangeToken: string;
}
