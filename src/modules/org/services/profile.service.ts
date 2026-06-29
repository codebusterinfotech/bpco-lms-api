// src/modules/org/profile.service.ts
import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { IsNull, Not } from 'typeorm';
import { getContext } from '../../../common/context/async-context';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { Session } from '../../../entities/tenant/session.entity';
import { AuditService } from '../../../common/services/audit.service';
import { PasswordService } from '../../auth/services/password.service';
import { buildUserDto, UserDto } from '../user-mapper';
import { ChangePasswordDto, UpdateMeDto } from '../dto/profile.dto';

@Injectable()
export class ProfileService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
  ) {}

  // ---- PATCH /me ------------------------------------------------------------
  async updateMe(dto: UpdateMeDto): Promise<UserDto> {
    const id = getContext().userId!;
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(User);
      const user = await repo.findOne({ where: { id, deletedAt: IsNull() } });
      if (!user) throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Authentication required.' });

      const patch: Partial<User> = {};
      const changed: string[] = [];
      if (dto.name !== undefined && dto.name !== user.name) { patch.name = dto.name; changed.push('name'); }
      if (dto.designation !== undefined) { patch.designation = dto.designation; changed.push('designation'); }
      if (dto.employeeId !== undefined) { patch.employeeId = dto.employeeId; changed.push('employeeId'); }
      if (dto.mobile !== undefined) { patch.mobile = dto.mobile; changed.push('mobile'); }

      if (changed.length > 0) {
        await repo.update(id, patch);
        await this.audit.logWith(m, {
          action: 'user.profile_updated_self',
          category: 'user',
          entityType: 'user',
          entityId: id,
          details: { changedFields: changed },
        });
      }
      const dto2 = await buildUserDto(m, id);
      return dto2!;
    });
  }

  // ---- POST /me/change-password --------------------------------------------
  async changePassword(dto: ChangePasswordDto, currentJti: string): Promise<void> {
    const id = getContext().userId!;
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(User);
      const user = await repo.findOne({ where: { id, deletedAt: IsNull() } });
      if (!user || !user.passwordHash) {
        throw new UnauthorizedException({ code: 'PASSWORD_CURRENT_WRONG', message: 'Current password is incorrect.' });
      }
      const ok = await this.passwords.compare(dto.currentPassword, user.passwordHash);
      if (!ok) {
        throw new UnauthorizedException({ code: 'PASSWORD_CURRENT_WRONG', message: 'Current password is incorrect.' });
      }
      const newHash = await this.passwords.hash(dto.newPassword);
      await repo.update(id, { passwordHash: newHash });
      // Revoke all OTHER sessions; keep the current one (by jti).
      await m.getRepository(Session).update(
        { userId: id, accessTokenJti: Not(currentJti), revokedAt: IsNull() },
        { revokedAt: new Date(), revokedReason: 'password_changed_self' },
      );
      await this.audit.logWith(m, {
        action: 'user.password_changed_self',
        category: 'user',
        entityType: 'user',
        entityId: id,
      });
    });
  }
}
