// test/e2e/identity.e2e-spec.ts
//
// BP-1.2 / DEC-23: one login per person across all workspaces.
// Covers docs/design/BP-1.2-one-login-per-person.md §6.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { requestContext } from '../../src/common/context/async-context';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { applyTenantMigrations } from '../../src/database/tenant-migrations';
import { GoogleAuthService } from '../../src/modules/auth/services/google-auth.service';
import { TEST_TENANTS } from '../setup/test-env';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

const MAIN = TEST_TENANTS.main; // admin@testco.test, also made a member of "multico" below
const OTHER = TEST_TENANTS.other;

describe('One login per person (identities)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let identities: IdentityService;
  let provisioning: TenantProvisioningService;
  const sentMail: MailMessage[] = [];

  const http = () => request(app.getHttpServer());

  const login = (subdomain: string, email: string, password: string) =>
    http().post('/api/v1/auth/login').set('Host', hostFor(subdomain)).send({ email, password });

  const provision = async (subdomain: string, email: string, password: string) =>
    provisioning.provision({
      subdomain,
      name: `${subdomain} Corp`,
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(password, 10),
    });

  const setMemberStatus = (subdomain: string, email: string, status: string) =>
    ds.query(`UPDATE "tenant_${subdomain}".users SET status = $2 WHERE email_hash = $1`, [emailHash(email), status]);

  /** Pulls the token= value out of the last email with a link token sent to `to` (security notices have none). */
  const tokenFromMail = (to: string): string => {
    const msg = [...sentMail].reverse().find((m) => m.to === to && /token=/.test(m.text));
    const match = msg?.text.match(/token=([A-Za-z0-9_-]+)/);
    if (!match) throw new Error(`No token mail found for ${to}`);
    return match[1];
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    identities = app.get(IdentityService);
    provisioning = app.get(TenantProvisioningService);
    // Spy on the class: several modules provide their own MailService instance.
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    // MAIN becomes a member of a second workspace. The new password hash must be
    // ignored: an existing login is never overwritten (DEC-11 / DEC-23).
    await provision('multico', MAIN.email, 'Ignored@12345');
  });

  afterAll(async () => {
    await app.close();
  });

  /** Clears the remembered workspace, so central login shows the full list again. */
  const forgetLastWorkspace = (email: string) =>
    ds.query(`UPDATE public.identities SET last_tenant_id = NULL WHERE email_hash = $1`, [emailHash(email)]);

  it('links a new workspace to the existing login instead of overwriting it', async () => {
    const rows = await ds.query(`SELECT count(*)::int AS n FROM public.identities WHERE email_hash = $1`, [emailHash(MAIN.email)]);
    expect(rows[0].n).toBe(1);
    await login('multico', MAIN.email, 'Ignored@12345').expect(401);
  });

  it('one password opens every workspace the person belongs to', async () => {
    await login(MAIN.subdomain, MAIN.email, MAIN.password).expect(200);
    await login('multico', MAIN.email, MAIN.password).expect(200);
  });

  it('central login checks the password once and lists every workspace', async () => {
    await forgetLastWorkspace(MAIN.email); // else app. goes straight to the last one (BP-2.3)
    const res = await http()
      .post('/api/v1/auth/central-login')
      .set('Host', 'localhost')
      .send({ email: MAIN.email, password: MAIN.password })
      .expect((r) => expect([200, 201]).toContain(r.status));
    expect(res.body.multiTenant).toBe(true);
    const subs = res.body.tenants.map((t: { subdomain: string }) => t.subdomain).sort();
    expect(subs).toEqual(['multico', MAIN.subdomain].sort());
  });

  it('SEC60 a deactivated member or a Google-only account answers like an unknown email until the password is right', async () => {
    const unknown = await login('multico', 'nobody-sec60@identity.test', 'Wrong@12345').expect(401);
    await setMemberStatus('multico', MAIN.email, 'deactivated');
    try {
      const deactivated = await login('multico', MAIN.email, 'Wrong@12345').expect(401);
      expect(deactivated.body.code).toBe('AUTH_INVALID_CREDENTIALS');
      expect(deactivated.body.message).toBe(unknown.body.message);
    } finally {
      await setMemberStatus('multico', MAIN.email, 'active');
    }
    const [{ password_hash: hash }] = await ds.query(`SELECT password_hash FROM public.identities WHERE email_hash = $1`, [emailHash(MAIN.email)]);
    await ds.query(`UPDATE public.identities SET password_hash = NULL WHERE email_hash = $1`, [emailHash(MAIN.email)]); // Google only
    try {
      const googleOnly = await login('multico', MAIN.email, 'Any@12345').expect(401);
      expect(googleOnly.body.code).toBe('AUTH_INVALID_CREDENTIALS');
      expect(googleOnly.body.message).toBe(unknown.body.message);
      expect(unknown.body.message).toMatch(/Continue with Google/);
    } finally {
      await ds.query(`UPDATE public.identities SET password_hash = $2 WHERE email_hash = $1`, [emailHash(MAIN.email), hash]);
    }
  });

  it('deactivation in one workspace does not block the others', async () => {
    await setMemberStatus('multico', MAIN.email, 'deactivated');
    try {
      const res = await login('multico', MAIN.email, MAIN.password).expect(403);
      expect(res.body.code).toBe('AUTH_ACCOUNT_DEACTIVATED');
      await login(MAIN.subdomain, MAIN.email, MAIN.password).expect(200);
    } finally {
      await setMemberStatus('multico', MAIN.email, 'active');
    }
  });

  it('an admin lock in one workspace does not block the others', async () => {
    await setMemberStatus('multico', MAIN.email, 'locked');
    try {
      const res = await login('multico', MAIN.email, MAIN.password).expect(403);
      expect(res.body.code).toBe('AUTH_ACCOUNT_LOCKED');
      await login(MAIN.subdomain, MAIN.email, MAIN.password).expect(200);
    } finally {
      await setMemberStatus('multico', MAIN.email, 'active');
    }
  });

  describe('per-person lockout', () => {
    const P = { email: 'lock@person.test', password: 'Lock@12345' };

    beforeAll(async () => {
      await provision('lockone', P.email, P.password);
      await provision('locktwo', P.email, 'Ignored@12345');
    });

    it('wrong passwords in one workspace lock the person in every workspace', async () => {
      for (let i = 0; i < 5; i++) await login('lockone', P.email, 'Wrong@12345').expect(401);
      const res = await login('locktwo', P.email, P.password).expect(403);
      expect(res.body.code).toBe('AUTH_ACCOUNT_LOCKED');
      expect(res.body.details.lockReason).toBe('failed_logins');
    });

    it('unlocks after the wait', async () => {
      await ds.query(`UPDATE public.identities SET locked_until = now() - interval '1 second' WHERE email_hash = $1`, [
        emailHash(P.email),
      ]);
      await login('locktwo', P.email, P.password).expect(200);
    });
  });

  describe('password reset', () => {
    const P = { email: 'reset@person.test', password: 'Reset@12345', next: 'Fresh@67890' };

    beforeAll(async () => {
      await provision('resetone', P.email, P.password);
      await provision('resettwo', P.email, 'Ignored@12345');
    });

    it('a reset from one workspace sets the password everywhere and ends every session', async () => {
      const one = cookiesFrom((await login('resetone', P.email, P.password).expect(200)).headers['set-cookie'] as unknown as string[]);
      const two = cookiesFrom((await login('resettwo', P.email, P.password).expect(200)).headers['set-cookie'] as unknown as string[]);

      await http().post('/api/v1/auth/forgot-password').set('Host', hostFor('resetone')).send({ email: P.email }).expect((r) => expect([200, 201]).toContain(r.status));
      const token = tokenFromMail(P.email);
      await http()
        .post('/api/v1/auth/reset-password')
        .set('Host', hostFor('resetone'))
        .send({ token, newPassword: P.next })
        .expect((r) => expect([200, 201]).toContain(r.status));

      await http().get('/api/v1/me').set('Host', hostFor('resetone')).set('Cookie', one).expect(401);
      await http().get('/api/v1/me').set('Host', hostFor('resettwo')).set('Cookie', two).expect(401);
      await login('resettwo', P.email, P.next).expect(200);
      await login('resetone', P.email, P.password).expect(401);
    });

    it('a used reset link cannot be used again', async () => {
      const token = tokenFromMail(P.email);
      await http()
        .post('/api/v1/auth/reset-password')
        .set('Host', hostFor('resetone'))
        .send({ token, newPassword: 'Again@12345' })
        .expect(401);
    });
  });

  describe('invites', () => {
    // A dedicated person with their own workspace, so other suites' people stay untouched.
    const INVITEE = { subdomain: 'inviteeco', email: 'invitee@person.test', password: 'Invitee@12345' };
    let adminCookies = '';

    beforeAll(async () => {
      await provision(INVITEE.subdomain, INVITEE.email, INVITEE.password);
      const res = await login(MAIN.subdomain, MAIN.email, MAIN.password).expect(200);
      adminCookies = cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
    });

    it('a person who already has a login accepts with that password (no new password)', async () => {
      await http()
        .post('/api/v1/users')
        .set('Host', hostFor(MAIN.subdomain))
        .set('Cookie', adminCookies)
        .send({ email: INVITEE.email, name: 'Invitee', roles: ['learner'] })
        .expect(201);
      const token = tokenFromMail(INVITEE.email);

      const preview = await http().get(`/api/v1/invites/${token}`).set('Host', hostFor(MAIN.subdomain)).expect(200);
      expect(preview.body.invite.existingAccount).toBe(true);

      const wrong = await http()
        .post(`/api/v1/invites/${token}/accept`)
        .set('Host', hostFor(MAIN.subdomain))
        .send({ password: 'NotMine@12345' })
        .expect(401);
      expect(wrong.body.code).toBe('INVITE_PASSWORD_WRONG');

      await http()
        .post(`/api/v1/invites/${token}/accept`)
        .set('Host', hostFor(MAIN.subdomain))
        .send({ password: INVITEE.password })
        .expect((r) => expect([200, 201]).toContain(r.status));

      // Their original password still works in their original workspace.
      await login(INVITEE.subdomain, INVITEE.email, INVITEE.password).expect(200);
      await forgetLastWorkspace(INVITEE.email); // list, not the remembered workspace (BP-2.3)
      const central = await http()
        .post('/api/v1/auth/central-login')
        .set('Host', 'localhost')
        .send({ email: INVITEE.email, password: INVITEE.password })
        .expect((r) => expect([200, 201]).toContain(r.status));
      const subs = central.body.tenants.map((t: { subdomain: string }) => t.subdomain).sort();
      expect(subs).toEqual([INVITEE.subdomain, MAIN.subdomain].sort());
    });

    it('a brand-new person sets their password when accepting', async () => {
      const email = 'newbie@person.test';
      await http()
        .post('/api/v1/users')
        .set('Host', hostFor(MAIN.subdomain))
        .set('Cookie', adminCookies)
        .send({ email, name: 'New Person', roles: ['learner'] })
        .expect(201);
      const token = tokenFromMail(email);
      const preview = await http().get(`/api/v1/invites/${token}`).set('Host', hostFor(MAIN.subdomain)).expect(200);
      expect(preview.body.invite.existingAccount).toBe(false);
      await http()
        .post(`/api/v1/invites/${token}/accept`)
        .set('Host', hostFor(MAIN.subdomain))
        .send({ password: 'Newbie@12345' })
        .expect((r) => expect([200, 201]).toContain(r.status));
      await login(MAIN.subdomain, email, 'Newbie@12345').expect(200);
    });

    it('an admin cannot change the email of a person who uses the login in other workspaces', async () => {
      const [row] = await ds.query(`SELECT id FROM "tenant_${MAIN.subdomain}".users WHERE email_hash = $1`, [emailHash(INVITEE.email)]);
      const res = await http()
        .patch(`/api/v1/users/${row.id}`)
        .set('Host', hostFor(MAIN.subdomain))
        .set('Cookie', adminCookies)
        .send({ email: 'changed@person.test' })
        .expect(409);
      expect(res.body.code).toBe('EMAIL_SHARED_LOGIN');
    });
  });

  describe('Google sign-in linking', () => {
    const inTenant = async <T>(subdomain: string, fn: () => Promise<T>): Promise<T> => {
      const [t] = await ds.query(`SELECT id, schema_name FROM public.tenants WHERE subdomain = $1`, [subdomain]);
      return requestContext.run({ tenantId: t.id, tenantSchema: t.schema_name, subdomain, requestId: 'test' }, fn);
    };
    const signIn = (subdomain: string, email: string, sub: string) =>
      inTenant(subdomain, () => (app.get(GoogleAuthService) as any).signInIdentity(email, sub));

    it('links Google to the person once, then works in every workspace they belong to', async () => {
      await signIn(MAIN.subdomain, MAIN.email, 'google-sub-main');
      await expect(signIn('multico', MAIN.email, 'google-sub-main')).resolves.toBeDefined();
      const logins = await ds.query(
        `SELECT count(*)::int AS n FROM public.identity_logins l JOIN public.identities i ON i.id = l.identity_id
          WHERE i.email_hash = $1 AND l.provider = 'google'`,
        [emailHash(MAIN.email)],
      );
      expect(logins[0].n).toBe(1);
    });

    it('rejects a different Google account for the same person', async () => {
      await expect(signIn(MAIN.subdomain, MAIN.email, 'google-sub-other')).rejects.toMatchObject({
        googleCode: 'AUTH_GOOGLE_EMAIL_MISMATCH',
      });
    });

    it('rejects the same Google account used for a different person', async () => {
      await expect(signIn(OTHER.subdomain, OTHER.email, 'google-sub-main')).rejects.toMatchObject({
        googleCode: 'AUTH_GOOGLE_EMAIL_MISMATCH',
      });
    });
  });

  it('2FA turned on once is asked in every workspace', async () => {
    const P = { email: 'twofa@person.test', password: 'TwoFa@12345' };
    await provision('faone', P.email, P.password);
    await provision('fatwo', P.email, 'Ignored@12345');
    await ds.query(
      `UPDATE public.identities SET totp_enabled_at = now(), totp_secret_enc = 'x' WHERE email_hash = $1`,
      [emailHash(P.email)],
    );
    for (const sub of ['faone', 'fatwo']) {
      const res = await login(sub, P.email, P.password).expect(200);
      expect(res.body.twoFactorRequired).toBe(true);
    }
  });

  describe('migration of an old-style workspace (BP-1.2 move + BP-1.12 drop)', () => {
    const email = 'legacy@person.test';
    const older = { password: 'Older@12345', at: '2026-01-01T00:00:00Z' };
    const newer = { password: 'Newer@12345', at: '2026-05-01T00:00:00Z' };

    /**
     * Turns a fresh workspace back into the pre-BP-1.2 shape (old login columns,
     * no identity link required) and puts in a user with their own password.
     */
    const legacyUser = async (subdomain: string, password: string, lastLoginAt: string) => {
      const s = `tenant_${subdomain}`;
      await ds.query(`ALTER TABLE "${s}".users DROP CONSTRAINT IF EXISTS users_identity_required`);
      await ds.query(`ALTER TABLE "${s}".users
        ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255), ADD COLUMN IF NOT EXISTS google_id VARCHAR(255),
        ADD COLUMN IF NOT EXISTS totp_secret_enc TEXT, ADD COLUMN IF NOT EXISTS totp_enabled_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS totp_recovery_codes JSONB, ADD COLUMN IF NOT EXISTS totp_last_step BIGINT`);
      const [u] = await ds.query(
        `INSERT INTO "${s}".users (email_hash, email_enc, name, password_hash, status, last_login_at)
         VALUES ($1, $2, 'Legacy', $3, 'active', $4) RETURNING id`,
        [emailHash(email), encryptEmail(email), await bcrypt.hash(password, 10), lastLoginAt],
      );
      await ds.query(`INSERT INTO "${s}".user_roles (user_id, role) VALUES ($1, 'learner')`, [u.id]);
      return u.id as string;
    };
    /** Directory row once the person is linked (the directory always requires the link now). */
    const directory = async (subdomain: string, userId: string) => {
      const [t] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [subdomain]);
      const [u] = await ds.query(`SELECT identity_id FROM "tenant_${subdomain}".users WHERE id = $1`, [userId]);
      await ds.query(
        `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
         VALUES ($1, $2, $3, $4, 'active', $5)`,
        [emailHash(email), encryptEmail(email), t.id, userId, u.identity_id],
      );
    };

    beforeAll(async () => {
      await provision('legacya', 'owner-a@legacy.test', 'Owner@12345');
      await provision('legacyb', 'owner-b@legacy.test', 'Owner@12345');
      const a = await legacyUser('legacya', older.password, older.at);
      const b = await legacyUser('legacyb', newer.password, newer.at);
      await applyTenantMigrations(ds, 'tenant_legacya');
      await applyTenantMigrations(ds, 'tenant_legacyb');
      await directory('legacya', a);
      await directory('legacyb', b);
    });

    it('the old login columns are gone afterwards and the link is required (BP-1.12)', async () => {
      const cols = await ds.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'tenant_legacya' AND table_name = 'users'
            AND column_name IN ('password_hash','google_id','totp_secret_enc','locked_until','failed_login_count','lock_reason')`,
      );
      expect(cols).toEqual([]);
      await expect(
        ds.query(`INSERT INTO "tenant_legacya".users (email_hash, email_enc, name, status) VALUES ('x', 'y', 'No Login', 'active')`),
      ).rejects.toThrow(/users_identity_required/);
    });

    it('merges into one login; the most recent login wins (Q1 a)', async () => {
      const rows = await ds.query(`SELECT count(*)::int AS n FROM public.identities WHERE email_hash = $1`, [emailHash(email)]);
      expect(rows[0].n).toBe(1);
      await login('legacya', email, newer.password).expect(200);
      await login('legacyb', email, newer.password).expect(200);
      await login('legacya', email, older.password).expect(401);
    });

    it('re-running the migrations changes nothing (and does not fail without the old columns)', async () => {
      const before = await ds.query(`SELECT id, updated_at FROM public.identities WHERE email_hash = $1`, [emailHash(email)]);
      await applyTenantMigrations(ds, 'tenant_legacya');
      await applyTenantMigrations(ds, 'tenant_legacyb');
      const after = await ds.query(`SELECT id, updated_at FROM public.identities WHERE email_hash = $1`, [emailHash(email)]);
      expect(after).toEqual(before);
    });

    it('stops with a clear error if a member has no login', async () => {
      await provision('legacyc', 'owner-c@legacy.test', 'Owner@12345');
      await ds.query(`ALTER TABLE "tenant_legacyc".users DROP CONSTRAINT users_identity_required`);
      await ds.query(`INSERT INTO "tenant_legacyc".users (email_hash, email_enc, name, status) VALUES ('h', 'e', 'Orphan', 'active')`);
      await expect(applyTenantMigrations(ds, 'tenant_legacyc')).rejects.toThrow(/have no login/);
      await ds.query(`DELETE FROM "tenant_legacyc".users WHERE email_hash = 'h'`);
      await applyTenantMigrations(ds, 'tenant_legacyc');
    });
  });

  it('the identity service lists memberships for the multi-workspace person', async () => {
    const identity = await identities.findByEmail(MAIN.email);
    const subs = (await identities.memberships(identity!.id)).map((m) => m.subdomain).sort();
    expect(subs).toEqual(['multico', MAIN.subdomain].sort());
  });
});
