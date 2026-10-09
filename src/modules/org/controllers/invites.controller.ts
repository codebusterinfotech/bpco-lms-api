// src/modules/org/invites.controller.ts
import { RateLimit } from '../../../common/rate-limit/rate-limit';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { Public } from '../../../common/decorators/public.decorator';
import { InvitesService } from '../services/invites.service';
import { AcceptInviteDto } from '../dto/profile.dto';

@ApiTags('invites (public)')
@Controller('invites')
export class InvitesController {
  constructor(private readonly svc: InvitesService) {}

  @Public()
  @Get(':token')
  @RateLimit('invite')
  @ApiOperation({ summary: 'Validate an invite token; returns prefill info' })
  validate(@Param('token') token: string) {
    return this.svc.validate(token);
  }

  @Public()
  @Post(':token/accept')
  @RateLimit('invite')
  @HttpCode(200)
  @ApiOperation({ summary: 'Accept invite: set password, activate, log in' })
  accept(
    @Param('token') token: string,
    @Body() dto: AcceptInviteDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.svc.accept(token, dto, req, res);
  }
}
