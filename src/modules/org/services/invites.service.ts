// src/modules/org/invites.service.ts
import {
  BadRequestException,
  GoneException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { IsNull } from 'typeorm';
import { ctxTenantId, getContext } from '../../../common/context/async-context';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { UserRole } from '../../../entities/tenant/user-role.entity';
import { InviteToken } from '../../../entities/tenant/invite-token.entity';
import { Tenant } from '../../../entities/public/tenant.entity';
import { UserDirectory } from '../../../entities/public/user-directory.entity';
import { AuditService } from '../../../common/services/audit.service';
import { TokenService } from '../../auth/services/token.service';
import { PasswordService } from '../../auth/services/password.service';
import { AuthService, AuthUser, TwoFactorRequired } from '../../auth/services/auth.service';
import { IdentityService } from '../../../database/identity/identity.service';
import { AcceptInviteDto } from '../dto/profile.dto';

@Injectable()
export class InvitesService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly identities: IdentityService,
  ) {}

  // ---- GET /invites/{token} -------------------------------------------------
  /**
   * Invite preview for the unauthenticated accept screen.
   *
   * The shape is the contract in api-spec §4: `{ invite, tenant }`. It
   * previously returned `{ user, tenant }` with only a name and email, so the
   * learner UI — which reads `res.invite` — rendered an empty card, and had no
   * expiry, inviter, roles or brand colour to show.
   */
  async validate(token: string): Promise<{
    invite: {
      email: string;
      userName: string;
      expiresAt: string;
      invitedBy: { name: string };
      rolesToAssign: string[];
      /** True when the person already has an ElevityHub login: accept with that password (DEC-23). */
      existingAccount: boolean;
    };
    tenant: { name: string; subdomain: string; primaryColor: string | null };
  }> {
    return this.tenantDb.runInTenant(async (m) => {
      const row = await this.resolveToken(m, token);
      const user = await m.getRepository(User).findOne({ where: { id: row.userId } });
      const tenant = await m.getRepository(Tenant).findOne({
        where: { id: getContext().tenantId ?? '' },
        select: { id: true, name: true, subdomain: true, primaryColor: true },
      });
      // Roles are assigned up front, at invite time, so they can be previewed.
      const roles = await m
        .getRepository(UserRole)
        .find({ where: { userId: row.userId }, select: { role: true } });
      // The admin who issued the invite; absent for tokens created by a system
      // path, which is why the screen tolerates an empty name.
      const inviter = row.createdBy
        ? await m
            .getRepository(User)
            .findOne({ where: { id: row.createdBy }, select: { id: true, name: true } })
        : null;

      const identity = user?.identityId ? await this.identities.findById(user.identityId, m) : null;
      return {
        invite: {
          email: user?.email ?? '',
          userName: user?.name ?? '',
          expiresAt: new Date(row.expiresAt).toISOString(),
          invitedBy: { name: inviter?.name ?? '' },
          rolesToAssign: roles.map((r) => r.role),
          existingAccount: !!identity?.passwordHash,
        },
        tenant: {
          name: tenant?.name ?? '',
          subdomain: tenant?.subdomain ?? '',
          primaryColor: tenant?.primaryColor ?? null,
        },
      };
    });
  }

  // ---- POST /invites/{token}/accept ----------------------------------------
  /**
   * Accepts an invite. If the person already has an ElevityHub login, the
   * submitted password must be that existing password (it is not replaced).
   * Otherwise it becomes their new password, valid in every workspace (DEC-23).
   */
  async accept(
    token: string,
    dto: AcceptInviteDto,
    req: Request,
    res: Response,
  ): Promise<{ user: AuthUser; redirectTo: string } | TwoFactorRequired> {
    const userId = await this.tenantDb.runInTenant(async (m) => {
      const row = await this.resolveToken(m, token);
      const member = await m.getRepository(User).findOne({ where: { id: row.userId } });
      const identity = member?.identityId ? await this.identities.findById(member.identityId, m) : null;
      if (!member || !identity) {
        throw new BadRequestException({ code: 'INVITE_TOKEN_INVALID', message: 'This invite link is invalid.' });
      }
      if (identity.passwordHash) {
        const ok = await this.passwords.compare(dto.password, identity.passwordHash);
        if (!ok) {
          throw new UnauthorizedException({
            code: 'INVITE_PASSWORD_WRONG',
            message: 'You already have an ElevityHub login. Enter that password to accept.',
          });
        }
      } else {
        // The invite link reached the owner's mailbox, so the email is proved.
        await this.identities.update(identity.id, {
          passwordHash: await this.passwords.hash(dto.password),
          passwordChangedAt: new Date(),
          emailUnproven: false,
        });
      }
      await m.getRepository(User).update(row.userId, {
        // Only overwrite the name when the client actually supplied one;
        // otherwise keep what the inviting admin set.
        ...(dto.name ? { name: dto.name } : {}),
        status: 'active',
        inviteAcceptedAt: new Date(),
      });
      await m
        .getRepository(UserDirectory)
        .update({ tenantId: ctxTenantId(), tenantUserId: row.userId }, { status: 'active' });
      await m.getRepository(InviteToken).update(row.id, { usedAt: new Date() });
      await this.audit.logWith(m, {
        action: 'user.invite_accepted',
        category: 'user',
        entityType: 'user',
        entityId: row.userId,
      });
      return row.userId;
    });

    // Log the user in (session + cookies) after activation commits.
    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id: userId, deletedAt: IsNull() } }),
    );
    // The one exception to a Google-only workspace (SEC47): see assertSignInMethodAllowed.
    // SEC56: a person who already has 2FA on gets the code step first, as at sign-in.
    return this.auth.issueAuthOrChallengeFor(user!, req, res, 'password', true, { joiningByInvite: true });
  }

  // ---- token resolution -----------------------------------------------------
  private async resolveToken(m: import('typeorm').EntityManager, raw: string): Promise<InviteToken> {
    const lookup = this.tokens.hashToken(raw);
    const row = await m.getRepository(InviteToken).findOne({
      where: { tokenLookupHash: lookup },
    });
    if (!row) {
      throw new BadRequestException({ code: 'INVITE_TOKEN_INVALID', message: 'This invite link is invalid.' });
    }
    const ok = await this.passwords.compare(raw, row.tokenHash);
    if (!ok) {
      throw new BadRequestException({ code: 'INVITE_TOKEN_INVALID', message: 'This invite link is invalid.' });
    }
    if (row.usedAt) {
      throw new GoneException({ code: 'INVITE_TOKEN_USED', message: 'This invite has already been accepted.' });
    }
    if (row.invalidatedAt) {
      throw new GoneException({ code: 'INVITE_TOKEN_INVALIDATED', message: 'This invite link was superseded by a newer one.' });
    }
    if (row.expiresAt < new Date()) {
      throw new GoneException({ code: 'INVITE_TOKEN_EXPIRED', message: 'This invite link has expired.' });
    }
    // An invite only turns an invited person into a member. Anyone else (deactivated,
    // removed, already active) cannot use an old link to come back (SEC45).
    const member = await m.getRepository(User).findOne({ where: { id: row.userId }, select: { id: true, status: true, deletedAt: true } });
    if (!member || member.deletedAt || member.status !== 'pending_invite') {
      throw new BadRequestException({ code: 'INVITE_TOKEN_INVALID', message: 'This invite link is invalid.' });
    }
    return row;
  }
}
