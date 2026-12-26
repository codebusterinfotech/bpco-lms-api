// src/modules/sso/sso.controller.ts
import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, MaxLength } from 'class-validator';
import { SsoKeyGuard } from './sso-key.guard';
import { SsoLoginLink, SsoService } from './sso.service';

class SsoLoginLinkDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsEmail()
  @MaxLength(255)
  email: string;
}

/**
 * SW17 (client copy): called by the client's app, server to server, with
 * "Authorization: Bearer <SSO_API_KEY>" (SsoKeyGuard). No user session applies; with the key
 * not set every route here answers 404.
 */
@ApiExcludeController()
@UseGuards(SsoKeyGuard)
@Controller('sso')
export class SsoController {
  constructor(private readonly sso: SsoService) {}

  @Post('login-link')
  @HttpCode(200)
  loginLink(@Body() dto: SsoLoginLinkDto): Promise<SsoLoginLink> {
    return this.sso.loginLink(dto.email);
  }
}
