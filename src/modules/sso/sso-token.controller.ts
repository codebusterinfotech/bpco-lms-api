// src/modules/sso/sso-token.controller.ts
import { Body, Controller, ForbiddenException, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Request } from 'express';
import { RedisService } from '../../common/services/redis.service';
import { ssoBadTokenCounter } from '../../common/sso';
import { SsoTokenError } from '../../common/sso-token';
import { countBadTry } from './sso-limit';
import { SsoTokenGuard } from './sso-token.guard';
import { SsoLoginLink, SsoService } from './sso.service';

class SsoTokenDto {
  /** The token as the client's app put it in the address (?t=...). */
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  t: string;
}

/**
 * SW26 (client copy): sign-in the way the client's own apps do it. The client's main app sends
 * the person's browser to <learner site>/sso?t=<token>; the learner app hands the token to
 * this route and sends the browser on to the one-time address it gets (the same address as
 * POST /sso/login-link gives). Off unless SSO_ENC_KEY is set (SsoTokenGuard).
 */
@ApiExcludeController()
@UseGuards(SsoTokenGuard)
@Controller('sso')
export class SsoTokenController {
  constructor(
    private readonly sso: SsoService,
    private readonly redis: RedisService,
  ) {}

  @Post('token')
  @HttpCode(200)
  async token(@Body() dto: SsoTokenDto, @Req() req: Request): Promise<SsoLoginLink> {
    try {
      return await this.sso.tokenLogin(dto.t);
    } catch (err) {
      if (!(err instanceof SsoTokenError)) throw err;
      if (err.problem === 'expired') {
        throw new ForbiddenException({
          code: 'SSO_TOKEN_EXPIRED',
          message: "This sign-in link is too old. Open the LMS from your organisation's app again.",
        });
      }
      await countBadTry(this.redis, ssoBadTokenCounter(req.ip || 'unknown'));
      throw new ForbiddenException({ code: 'SSO_TOKEN_INVALID', message: 'This sign-in link cannot be read.' });
    }
  }
}
