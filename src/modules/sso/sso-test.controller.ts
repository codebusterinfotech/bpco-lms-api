// src/modules/sso/sso-test.controller.ts
import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { SsoTestDesignation, SsoTestService } from './sso-test.service';
import { SsoTestPageGuard } from './sso-token.guard';

class SsoTestTokenDto {
  /** The id of a designation of the company's list. Nothing else can be named. */
  @IsInt()
  @Min(1)
  @Max(2147483647)
  designation_id: number;
}

/**
 * SW26 (client copy): the routes behind the learner site's test page (/sso-test). It stands in
 * for the client's app while that app is not connected: it lists the designations and gives,
 * for the test person of one of them, the address the client's app would send a browser to.
 * No sign-in is needed, so these routes are there only with SSO_TEST_PAGE=true, and they can
 * name test people only (Employee ID "SSOTEST-<designation id>").
 */
@ApiExcludeController()
@UseGuards(SsoTestPageGuard)
@Controller('sso/test')
export class SsoTestController {
  constructor(private readonly test: SsoTestService) {}

  @Get('designations')
  designations(): Promise<{ items: SsoTestDesignation[] }> {
    return this.test.designations();
  }

  @Post('token')
  @HttpCode(200)
  token(@Body() dto: SsoTestTokenDto): Promise<{ url: string }> {
    return this.test.token(dto.designation_id);
  }
}
