// src/modules/superadmin/superadmin.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SuperadminController } from './superadmin.controller';
import { SuperadminService } from './superadmin.service';
import { SuperadminGuard } from './superadmin.guard';

/** M4 §9 — cross-tenant platform maintenance (quiz stats recompute). */
@Module({
  imports: [AuthModule],
  controllers: [SuperadminController],
  providers: [SuperadminService, SuperadminGuard],
})
export class SuperadminModule {}
