// src/modules/sso/sso-test.controller.ts
import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { SsoTestPeople, SsoTestService } from './sso-test.service';
import { SsoTestPageGuard } from './sso-test.guard';

class SsoTestCodeDto {
  /** The access code of the page (SSO_TEST_CODE). SsoTestPageGuard has checked it. */
  @IsString()
  code: string;
}

class SsoTestPeopleDto extends SsoTestCodeDto {
  /** Part of a name, a number or a designation. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  page?: number;
}

class SsoTestTokenDto extends SsoTestCodeDto {
  /** The number (Employee ID) of a learner of the list. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  number: string;
}

/**
 * SW26, SW41 (client copy): the routes behind the learner site's test page (/sso-test). It
 * stands in for the client's app while that app is not connected: it lists the learners and
 * gives, for one of them, the address the client's app would send a browser to. No sign-in is
 * needed, so every call carries the page's access code. Both are POST, so that the code never
 * stands in an address or a server log.
 */
@ApiExcludeController()
@UseGuards(SsoTestPageGuard)
@Controller('sso/test')
export class SsoTestController {
  constructor(private readonly test: SsoTestService) {}

  @Post('people')
  @HttpCode(200)
  people(@Body() dto: SsoTestPeopleDto): Promise<SsoTestPeople> {
    return this.test.people(dto.q, dto.page);
  }

  @Post('token')
  @HttpCode(200)
  token(@Body() dto: SsoTestTokenDto): Promise<{ url: string }> {
    return this.test.token(dto.number);
  }
}
