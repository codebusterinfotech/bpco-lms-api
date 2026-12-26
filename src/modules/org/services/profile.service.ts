// src/modules/org/profile.service.ts
import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { IsNull } from 'typeorm';
import { getContext } from '../../../common/context/async-context';
import { ssoTokenEnabled } from '../../../common/sso';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { AuditService } from '../../../common/services/audit.service';
import { PasswordService } from '../../auth/services/password.service';
import { assertCurrentPassword } from '../../auth/current-password';
import { IdentityService } from '../../../database/identity/identity.service';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
import { recordForPerson } from '../../auth/sign-in-reason';
import { buildUserDto, UserDto } from '../user-mapper';
import { ChangePasswordDto, UpdateMeDto } from '../dto/profile.dto';

@Injectable()
export class ProfileService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
    private readonly identities: IdentityService,
    private readonly signInEvents: SignInEventService,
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
      if (dto.employeeId !== undefined) {
        // SW26: with sign-in by Employee ID on, this number says who a person is. Only an admin
        // changes it (Users page); sending the same number again changes nothing and is fine.
        if (ssoTokenEnabled() && (dto.employeeId?.trim() || null) !== (user.employeeId?.trim() || null)) {
          throw new ForbiddenException({
            code: 'EMPLOYEE_ID_LOCKED',
            message: "Your Employee ID signs you in from your organisation's app. Ask your LMS admin to change it.",
          });
        }
        patch.employeeId = dto.employeeId;
        changed.push('employeeId');
      }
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
  /**
   * Changes the person's password (valid in every workspace, DEC-23). Keeps the
   * caller's current session; revokes all their other sessions everywhere.
   * Saved on the "Sign-in activity" tab only, not as a change (OP71).
   */
  async changePassword(dto: ChangePasswordDto, currentJti: string): Promise<void> {
    const id = getContext().userId!;
    const identity = await this.identities.findForTenantUser(id);
    const row = { event: 'password_changed' as const, method: 'password' as const, userId: id, email: identity?.email ?? null };
    if (!identity || !identity.passwordHash) {
      await this.signInEvents.record({ ...row, result: 'failed', reason: identity ? 'wrong_auth_method' : 'wrong_password' });
      throw new UnauthorizedException({ code: 'PASSWORD_CURRENT_WRONG', message: 'Current password is incorrect.' });
    }
    try {
      await assertCurrentPassword(this.identities, this.passwords, identity, dto.currentPassword); // SEC66
    } catch (err) {
      const locked = (err as { response?: { code?: string } }).response?.code === 'AUTH_ACCOUNT_LOCKED';
      await this.signInEvents.record({ ...row, result: 'failed', reason: locked ? 'locked' : 'wrong_password' });
      throw err;
    }
    await this.identities.setPassword(
      identity.id,
      await this.passwords.hash(dto.newPassword),
      'password_changed_self',
      currentJti,
    );
    // The new password is the person's, in every workspace: each gets the row (DEC-186, user a).
    await recordForPerson(this.signInEvents, this.identities, identity.id, {
      event: row.event,
      method: row.method,
      email: row.email,
      result: 'success',
    });
  }
}
