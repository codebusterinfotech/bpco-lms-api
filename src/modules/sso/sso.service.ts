// src/modules/sso/sso.service.ts
//
// SW17 (client copy): the client's own app signs its people in to the LMS. Its server asks
// for a one-time address for one person (by email) and sends the browser there. The address
// carries the same one-time code as the product's other jumps (POST /auth/exchange redeems
// it), so the session, the cookies and the "Sign-in activity" row are made in one place.
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { IsNull } from 'typeorm';
import { ctxTenantId, getContext } from '../../common/context/async-context';
import { emailHash, normalizeEmail } from '../../common/crypto/email-crypto';
import { AuditService } from '../../common/services/audit.service';
import { RedisService } from '../../common/services/redis.service';
import { SSO_LINK_TTL_SEC, SSO_REFUSED_ROLES, ssoKeepSignedIn } from '../../common/sso';
import { tenantUrl } from '../../common/tenant-url';
import { assertWorkspaceOpen } from '../../common/workspace-status';
import { IdentityService } from '../../database/identity/identity.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { UserDirectory } from '../../entities/public/user-directory.entity';
import { InviteToken } from '../../entities/tenant/invite-token.entity';
import { UserRole } from '../../entities/tenant/user-role.entity';
import { User } from '../../entities/tenant/user.entity';
import { EXCHANGE_KEY_PREFIX } from '../auth/auth.constants';
import type { ExchangePayload } from '../auth/services/central-auth.service';

export interface SsoLoginLink {
  /** Send the person's browser here at once. Works one time. */
  url: string;
  expiresInSec: number;
}

@Injectable()
export class SsoService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly identities: IdentityService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  /** POST /sso/login-link: a one-time sign-in address for a person the admin has added. The key is checked by SsoKeyGuard. */
  async loginLink(email: string): Promise<SsoLoginLink> {
    const ctx = getContext();
    if (!ctx.tenantId || !ctx.subdomain) {
      throw new NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'No workspace found at this address.' });
    }

    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { emailHash: emailHash(normalizeEmail(email)), deletedAt: IsNull() } }),
    );
    const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
    if (!user || !identity) {
      throw new NotFoundException({
        code: 'SSO_USER_NOT_FOUND',
        message: 'No person with this email in the LMS. The LMS admin must add them first.',
      });
    }
    // A lock by the admin counts; a short lock after wrong passwords does not, because SSO uses no password.
    if (user.status === 'deactivated' || user.status === 'locked' || identity.status === 'disabled') {
      throw new ForbiddenException({ code: 'SSO_USER_BLOCKED', message: 'This person is switched off in the LMS.' });
    }
    const roles = (await this.tenantDb.withRepo(UserRole, (repo) => repo.find({ where: { userId: user.id } }))).map((r) => r.role as string);
    if (roles.some((r) => SSO_REFUSED_ROLES.includes(r)) || identity.totpEnabledAt) {
      throw new ForbiddenException({
        code: 'SSO_NOT_FOR_THIS_ACCOUNT',
        message: 'This account signs in on the LMS admin page with its own password.',
      });
    }
    assertWorkspaceOpen(roles); // BP-1.7: paused or suspended workspace

    if (user.status === 'pending_invite') await this.activate(user);

    const token = randomBytes(48).toString('hex');
    const payload: ExchangePayload = { userId: user.id, tenantId: ctx.tenantId, keep: ssoKeepSignedIn(), method: 'sso', via: 'sso' };
    await this.redis.setEx(EXCHANGE_KEY_PREFIX + token, JSON.stringify(payload), SSO_LINK_TTL_SEC);
    return { url: tenantUrl(ctx.subdomain, `/auth/callback?exchange=${token}`), expiresInSec: SSO_LINK_TTL_SEC };
  }

  /** The admin added this person and the client's app vouches for them: the open invite is done. */
  private async activate(user: User): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      await m.getRepository(User).update(user.id, { status: 'active', inviteAcceptedAt: new Date() });
      await m.getRepository(UserDirectory).update({ tenantId: ctxTenantId(), tenantUserId: user.id }, { status: 'active' });
      await m
        .getRepository(InviteToken)
        .update({ userId: user.id, usedAt: IsNull(), invalidatedAt: IsNull() }, { invalidatedAt: new Date() });
      await this.audit.logWith(m, {
        action: 'user.activated_by_sso',
        category: 'user',
        entityType: 'user',
        entityId: user.id,
        entityLabel: user.name,
        details: { by: 'sso' },
      });
    });
  }
}
