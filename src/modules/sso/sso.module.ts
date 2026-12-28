// src/modules/sso/sso.module.ts
import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service';
import { RedisService } from '../../common/services/redis.service';
import { SsoKeyGuard } from './sso-key.guard';
import { SsoController } from './sso.controller';
import { SsoService } from './sso.service';
import { SsoTestController } from './sso-test.controller';
import { SsoTestPageGuard } from './sso-test.guard';
import { SsoTestService } from './sso-test.service';
import { SsoTokenController } from './sso-token.controller';
import { SsoTokenGuard } from './sso-token.guard';

/**
 * Sign-in from the client's own app (client copy). Two ways in, each off unless its key is set:
 * SW17 POST /sso/login-link (SSO_API_KEY, server to server) and SW26 POST /sso/token
 * (SSO_ENC_KEY, the token of the client's apps), with the test page (SSO_TEST_PAGE and SSO_TEST_CODE).
 */
@Module({
  controllers: [SsoController, SsoTokenController, SsoTestController],
  providers: [SsoService, SsoTestService, SsoKeyGuard, SsoTokenGuard, SsoTestPageGuard, RedisService, AuditService],
})
export class SsoModule {}
