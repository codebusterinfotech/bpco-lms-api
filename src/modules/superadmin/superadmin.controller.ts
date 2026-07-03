// src/modules/superadmin/superadmin.controller.ts
import { Controller, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { SuperadminGuard } from './superadmin.guard';
import { SuperadminService } from './superadmin.service';

/** Platform-superadmin maintenance surface (M4 §9). Not part of the tenant role system. */
@ApiTags('superadmin')
@ApiSecurity('superadmin-token')
@Controller('superadmin')
@UseGuards(SuperadminGuard)
export class SuperadminController {
  constructor(private readonly svc: SuperadminService) {}

  @Post('tenants/:tenantId/quizzes/:quizId/recompute-stats')
  @HttpCode(200)
  @ApiOperation({ summary: 'Recompute a quiz\'s cached analytics from scratch' })
  recompute(@Param('tenantId') tenantId: string, @Param('quizId') quizId: string) {
    return this.svc.recomputeQuizStats(tenantId, quizId);
  }
}
