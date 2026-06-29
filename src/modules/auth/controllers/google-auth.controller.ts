// src/modules/auth/google-auth.controller.ts
import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { Public } from '../../../common/decorators/public.decorator';
import { GoogleAuthService } from '../services/google-auth.service';

/**
 * Google OAuth endpoints (api-spec §6). Both are full-page browser redirects,
 * NOT XHR — initiate 302s to Google; callback consumes the code and 302s back
 * into the SPA (to redirectTo on success, /login?error=<code> on failure).
 */
@ApiTags('auth')
@Controller('auth/google')
export class GoogleAuthController {
  constructor(private readonly google: GoogleAuthService) {}

  @Public()
  @Get('initiate')
  @ApiOperation({ summary: 'Redirect to Google OAuth consent (sets state cookie)' })
  initiate(@Req() req: Request, @Res() res: Response): Promise<void> {
    return this.google.initiate(req, res);
  }

  @Public()
  @Get('callback')
  @ApiOperation({ summary: 'Google OAuth callback — issues a session, redirects' })
  callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    return this.google.callback(code, state, req, res);
  }
}
