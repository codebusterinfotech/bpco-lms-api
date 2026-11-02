// test/e2e/sign-in-hardening.e2e-spec.ts
//
// BP-1.6 / DEC-25: rate limits (per-IP failures, per-email attempts, flood
// cap), lockout email + counter restart, new-device sign-in email.
// Covers docs/design/BP-1.6-sign-in-hardening.md §4.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { Redis } from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { rateLimitSettings } from '../../src/common/rate-limit/rate-limit';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { createTestApp, hostFor } from './helpers';

const SUB = 'hardco';
const ADMIN = { email: 'admin@hardco.test', password: 'Admin@12345' };
const CHROME_WIN =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const LIMIT_KEYS = [
  'RATE_LIMIT_IP_CAP',
  'RATE_LIMIT_SIGNIN_IP_FAILS',
  'RATE_LIMIT_SIGNIN_PER_EMAIL',
  'RATE_LIMIT_RESET_IP_FAILS',
  'RATE_LIMIT_RESET_PER_EMAIL',
  'RATE_LIMIT_INVITE_IP_FAILS',
  'RATE_LIMIT_REFRESH_IP',
  'RATE_LIMIT_VERIFY_IP',
];

describe('Sign-in hardening (BP-1.6)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let identities: IdentityService;
  let redis: Redis;
  const sentMail: MailMessage[] = [];
  let ipSeq = 0;

  const http = () => request(app.getHttpServer());
  /** A fresh client IP per test (trust proxy reads X-Forwarded-For). */
  const newIp = () => `10.16.0.${++ipSeq}`;
  const login = (email: string, password: string, ip: string, extra: Record<string, string> = {}) => {
    const r = http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).set('X-Forwarded-For', ip);
    for (const [k, v] of Object.entries(extra)) r.set(k, v);
    return r.send({ email, password });
  };
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;
  const mailTo = (to: string, subject: RegExp) => sentMail.filter((m) => m.to === to && subject.test(m.subject));
  /** Every limit high, then lower the ones a test is about. */
  const limits = (low: Record<string, number> = {}) => {
    for (const k of LIMIT_KEYS) process.env[k] = String(low[k] ?? 1000);
  };

  const addMember = async (email: string, password: string, roles: string[]) => {
    const { identity } = await identities.findOrCreate(ds.manager, email, await bcrypt.hash(password, 10));
    const [t] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [SUB]);
    const [u] = await ds.query(
      `INSERT INTO "tenant_${SUB}".users (email_hash, email_enc, name, status, identity_id)
       VALUES ($1, $2, 'Member', 'active', $3) RETURNING id`,
      [emailHash(email), encryptEmail(email), identity.id],
    );
    for (const role of roles) {
      await ds.query(`INSERT INTO "tenant_${SUB}".user_roles (user_id, role) VALUES ($1, $2)`, [u.id, role]);
    }
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [emailHash(email), encryptEmail(email), t.id, u.id, identity.id],
    );
  };

  beforeAll(async () => {
    process.env.RATE_LIMITS_DISABLED = '';
    app = await createTestApp();
    ds = app.get(DataSource);
    identities = app.get(IdentityService);
    redis = new Redis({ host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT || 6379), password: process.env.REDIS_PASSWORD || undefined });
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Hard Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
  });

  beforeEach(async () => {
    limits();
    const keys = await redis.keys('rl:*');
    if (keys.length) await redis.del(...keys);
  });

  afterAll(async () => {
    process.env.RATE_LIMITS_DISABLED = 'true';
    for (const k of LIMIT_KEYS) delete process.env[k];
    jest.restoreAllMocks();
    await redis.quit();
    await app.close();
  });

  // ---------------------------------------------------------------------------
  describe('rate limits', () => {
    it('per email: every attempt counts; the next one gets 429 with Retry-After', async () => {
      limits({ RATE_LIMIT_SIGNIN_PER_EMAIL: 3 });
      const ip = newIp();
      for (let i = 0; i < 3; i++) await login('nobody@hardco.test', 'Wrong@12345', ip).expect(401);
      const res = await login('nobody@hardco.test', 'Wrong@12345', ip).expect(429);
      expect(code(res)).toBe('AUTH_RATE_LIMITED');
      expect(res.body.message).toMatch(/^Too many attempts, try again in 15 minutes\.$/);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(800);
      await login(ADMIN.email, ADMIN.password, ip).expect(200); // other people from the same IP are fine
    });

    it('per IP: only failed attempts count; then even the right password waits', async () => {
      limits({ RATE_LIMIT_SIGNIN_IP_FAILS: 3 });
      const ip = newIp();
      for (let i = 0; i < 3; i++) await login(`guess${i}@hardco.test`, 'Wrong@12345', ip).expect(401);
      expect(code(await login(ADMIN.email, ADMIN.password, ip).expect(429))).toBe('AUTH_RATE_LIMITED');
      await login(ADMIN.email, ADMIN.password, newIp()).expect(200); // another IP is not affected
    });

    it('a busy office: many successful sign-ins from one IP are not limited', async () => {
      limits({ RATE_LIMIT_SIGNIN_IP_FAILS: 3 });
      const ip = newIp();
      for (let i = 0; i < 8; i++) await login(ADMIN.email, ADMIN.password, ip).expect(200);
    });

    it('flood cap: all requests from one IP count', async () => {
      limits({ RATE_LIMIT_IP_CAP: 4 });
      const ip = newIp();
      for (let i = 0; i < 4; i++) await login(ADMIN.email, ADMIN.password, ip).expect(200);
      await login(ADMIN.email, ADMIN.password, ip).expect(429);
    });

    it('SEC50 attempts for a person from another address do not use up their own', async () => {
      limits({ RATE_LIMIT_SIGNIN_PER_EMAIL: 3 });
      const stranger = newIp();
      for (let i = 0; i < 3; i++) await login(ADMIN.email, 'Wrong@12345', stranger).expect(401);
      expect(code(await login(ADMIN.email, 'Wrong@12345', stranger).expect(429))).toBe('AUTH_RATE_LIMITED');
      await login(ADMIN.email, ADMIN.password, newIp()).expect(200); // the real person, from their own address
    });

    it('SEC50 forgot password stays limited per email across addresses (no mail bombing)', async () => {
      limits({ RATE_LIMIT_RESET_PER_EMAIL: 2 });
      const forgot = (ip: string) =>
        http().post('/api/v1/auth/forgot-password').set('Host', hostFor(SUB)).set('X-Forwarded-For', ip).send({ email: 'mailbomb@hardco.test' });
      await forgot(newIp()).expect((r) => expect(r.status).toBeLessThan(300));
      await forgot(newIp()).expect((r) => expect(r.status).toBeLessThan(300));
      expect(code(await forgot(newIp()).expect(429))).toBe('AUTH_RATE_LIMITED');
    });

    it('forgot password: limited per email (stops mail bombing)', async () => {
      limits({ RATE_LIMIT_RESET_PER_EMAIL: 2 });
      const ip = newIp();
      const forgot = () =>
        http().post('/api/v1/auth/forgot-password').set('Host', hostFor(SUB)).set('X-Forwarded-For', ip).send({ email: ADMIN.email });
      await forgot().expect((r) => expect(r.status).toBeLessThan(300));
      await forgot().expect((r) => expect(r.status).toBeLessThan(300));
      expect(code(await forgot().expect(429))).toBe('AUTH_RATE_LIMITED');
    });

    it('invite links: failed lookups per IP are limited', async () => {
      limits({ RATE_LIMIT_INVITE_IP_FAILS: 2 });
      const ip = newIp();
      const open = () => http().get('/api/v1/invites/not-a-real-token').set('Host', hostFor(SUB)).set('X-Forwarded-For', ip);
      for (let i = 0; i < 2; i++) await open().expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
      await open().expect(429);
    });

    it('session renewal: capped per IP', async () => {
      limits({ RATE_LIMIT_REFRESH_IP: 2 });
      const ip = newIp();
      const renew = () => http().post('/api/v1/auth/refresh').set('Host', hostFor(SUB)).set('X-Forwarded-For', ip);
      await renew().expect(401);
      await renew().expect(401);
      await renew().expect(429);
    });

    it('the "off" switch for tests is ignored in production', () => {
      const env = process.env.NODE_ENV;
      process.env.RATE_LIMITS_DISABLED = 'true';
      try {
        expect(rateLimitSettings().disabled).toBe(true);
        process.env.NODE_ENV = 'production';
        expect(rateLimitSettings().disabled).toBe(false);
      } finally {
        process.env.NODE_ENV = env;
        process.env.RATE_LIMITS_DISABLED = '';
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('lockout email', () => {
    const P = { email: 'locky@hardco.test', password: 'Locky@12345' };
    beforeAll(() => addMember(P.email, P.password, ['learner']));

    it('the 5th wrong password locks and emails once; the 6th does not email again', async () => {
      const ip = newIp();
      for (let i = 0; i < 4; i++) await login(P.email, 'Wrong@12345', ip).expect(401);
      expect(mailTo(P.email, /Someone tried to sign in/)).toHaveLength(0);
      await login(P.email, 'Wrong@12345', ip).expect(401);
      const mails = mailTo(P.email, /Someone tried to sign in/);
      expect(mails).toHaveLength(1);
      expect(mails[0].text).toContain(`${SUB}.`);
      expect(mails[0].text).toContain('/forgot-password');

      await login(P.email, P.password, ip).expect(403); // locked, even with the right password
      await login(P.email, 'Wrong@12345', ip).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
      expect(mailTo(P.email, /Someone tried to sign in/)).toHaveLength(1);
    });

    it('after the lock ends the counter starts again (one slip does not re-lock)', async () => {
      await ds.query(`UPDATE public.identities SET locked_until = now() - interval '1 minute' WHERE email_hash = $1`, [
        emailHash(P.email),
      ]);
      const ip = newIp();
      await login(P.email, 'Wrong@12345', ip).expect(401);
      await login(P.email, P.password, ip).expect(200);
    });
  });

  // ---------------------------------------------------------------------------
  describe('new-device sign-in email', () => {
    const deviceCookie = (res: request.Response) =>
      ((res.headers['set-cookie'] as unknown as string[]) ?? []).find((c) => c.startsWith('elevity_dev='))?.split(';')[0];

    it('admin: silent on the very first sign-in, silent on a known browser, emails on a new one', async () => {
      const A = { email: 'newdev.admin@hardco.test', password: 'Admin@54321' };
      await addMember(A.email, A.password, ['learner', 'tenant_admin']);
      const ip = newIp();

      const first = await login(A.email, A.password, ip, { 'User-Agent': CHROME_WIN }).expect(200);
      const dev = deviceCookie(first);
      expect(dev).toBeDefined();
      expect(mailTo(A.email, /New sign-in/)).toHaveLength(0);

      await login(A.email, A.password, ip, { Cookie: dev!, 'User-Agent': CHROME_WIN }).expect(200);
      expect(mailTo(A.email, /New sign-in/)).toHaveLength(0);

      await login(A.email, A.password, ip, { 'User-Agent': CHROME_WIN }).expect(200); // no cookie = new browser
      const mails = mailTo(A.email, /New sign-in/);
      expect(mails).toHaveLength(1);
      expect(mails[0].text).toContain('Chrome on Windows');
      expect(mails[0].text).toContain(`${SUB}.`);
      expect(mails[0].text).toContain(ip);
    });

    it('learner: no email by default; yes when the setting is on', async () => {
      const L = { email: 'newdev.learner@hardco.test', password: 'Learn@54321' };
      await addMember(L.email, L.password, ['learner']);
      const ip = newIp();
      await login(L.email, L.password, ip).expect(200);
      await login(L.email, L.password, ip).expect(200);
      expect(mailTo(L.email, /New sign-in/)).toHaveLength(0);

      process.env.NEW_DEVICE_EMAIL_LEARNERS = 'true';
      try {
        await login(L.email, L.password, ip).expect(200);
        expect(mailTo(L.email, /New sign-in/)).toHaveLength(1);
      } finally {
        delete process.env.NEW_DEVICE_EMAIL_LEARNERS;
      }
    });
  });
});
