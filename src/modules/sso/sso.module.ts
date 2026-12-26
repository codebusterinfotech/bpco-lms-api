// src/modules/sso/sso.module.ts
import { Module } from '@nestjs/common';
import { AuditService } from '../../common/services/audit.service';
import { RedisService } from '../../common/services/redis.service';
import { SsoKeyGuard } from './sso-key.guard';
import { SsoController } from './sso.controller';
import { SsoService } from './sso.service';

/** SW17 (client copy): sign-in from the client's own app. Off unless SSO_API_KEY is set. */
@Module({
  controllers: [SsoController],
  providers: [SsoService, SsoKeyGuard, RedisService, AuditService],
})
export class SsoModule {}
