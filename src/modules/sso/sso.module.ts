// src/modules/sso/sso.module.ts
import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service';
import { RedisService } from '../../common/services/redis.service';
import { OrgModule } from '../org/org.module';
import { SsoKeyGuard } from './sso-key.guard';
import { SsoController } from './sso.controller';
import { SsoService } from './sso.service';
import { SsoTestController } from './sso-test.controller';
import { SsoTestService } from './sso-test.service';
import { SsoTokenController } from './sso-token.controller';
import { SsoTestPageGuard, SsoTokenGuard } from './sso-token.guard';

/**
 * Sign-in from the client's own app (client copy). Two ways in, each off unless its key is set:
 * SW17 POST /sso/login-link (SSO_API_KEY, server to server) and SW26 POST /sso/token
 * (SSO_ENC_KEY, the token of the client's apps), with the SW26 test page (SSO_TEST_PAGE).
 */
@Module({
  imports: [OrgModule], // SW26: the test people are added with the code of "add person"
  controllers: [SsoController, SsoTokenController, SsoTestController],
  providers: [SsoService, SsoTestService, SsoKeyGuard, SsoTokenGuard, SsoTestPageGuard, RedisService, AuditService],
})
export class SsoModule {}
