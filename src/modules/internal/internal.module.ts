// src/modules/internal/internal.module.ts
import { Controller, Get, Module, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request } from 'express';
import { RedisService } from '../../common/services/redis.service';
import { BunnyStorageService } from '../../common/services/bunny-storage.service';
import { BunnyStreamService } from '../../common/services/bunny-stream.service';
import { InternalAuditInterceptor, InternalAuditService, InternalAuthGuard } from './internal-auth';
import { AuthModule } from '../auth/auth.module';
import { InternalIdentitiesController } from './internal-identities.controller';
import { InternalReservedNamesController } from './internal-reserved-names.controller';
import { InternalWorkspacesController } from './internal-workspaces.controller';
import { InternalWorkspacesService } from './internal-workspaces.service';
import { WorkspacePurgeService } from './workspace-purge.service';
import { AuditService } from '../../common/services/audit.service';
import { AuditLogsModule } from '../audit/audit-logs.module';

/**
 * Internal API for the marketing API (BP-2.1, DEC-15). Every route here is
 * signed-request only; no user sign-in applies. Workspace endpoints and the
 * deleted-workspace purge: BP-2.2.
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
  imports: [AuthModule, AuditLogsModule],
  controllers: [InternalController, InternalWorkspacesController, InternalIdentitiesController, InternalReservedNamesController],
  providers: [
    RedisService,
    InternalAuthGuard,
    InternalAuditService,
    InternalAuditInterceptor,
    InternalWorkspacesService,
    WorkspacePurgeService,
    BunnyStorageService,
    BunnyStreamService,
    AuditService,
  ],
  exports: [InternalAuthGuard, InternalAuditService, InternalAuditInterceptor],
})
export class InternalModule {}
