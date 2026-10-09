// src/modules/internal/internal.module.ts
import { Controller, Get, Module, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request } from 'express';
import { RedisService } from '../../common/services/redis.service';
import { InternalAuditInterceptor, InternalAuditService, InternalAuthGuard } from './internal-auth';

/**
 * Internal API for the marketing API (BP-2.1, DEC-15). Every route here is
 * signed-request only; no user sign-in applies. The workspace endpoints come
 * in BP-2.2.
 */
@ApiExcludeController()
@Controller('internal')
@UseGuards(InternalAuthGuard)
@UseInterceptors(InternalAuditInterceptor)
export class InternalController {
  /** End-to-end check of keys, clock and allowlist. */
  @Get('ping')
  ping(@Req() req: Request & { internalAuth?: { keyId: string } }) {
    return { ok: true, keyId: req.internalAuth?.keyId };
  }
}

@Module({
  controllers: [InternalController],
  providers: [RedisService, InternalAuthGuard, InternalAuditService, InternalAuditInterceptor],
  exports: [InternalAuthGuard, InternalAuditService, InternalAuditInterceptor],
})
export class InternalModule {}
