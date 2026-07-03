// src/modules/superadmin/superadmin.module.ts
import { Module } from '@nestjs/common';
import { SuperadminController } from './superadmin.controller';
import { SuperadminService } from './superadmin.service';
import { SuperadminGuard } from './superadmin.guard';

/** M4 §9 — cross-tenant platform maintenance (quiz stats recompute). */
@Module({
  controllers: [SuperadminController],
  providers: [SuperadminService, SuperadminGuard],
})
export class SuperadminModule {}
