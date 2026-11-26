// test/e2e/sec93-hardening.e2e-spec.ts
//
// SEC93 part 2 (batch 35): L3 only our own domains resolve a workspace; L7 no sign-up token in the
// logs; L8 the public certificate verify row is only changed by its own workspace; L9 the
// seed-password dev helper refuses production.
import { Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { spawnSync } from 'child_process';
import * as path from 'path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailService } from '../../src/common/services/mail.service';
import { CertificateIssuerService } from '../../src/modules/certificates/certificate-issuer.service';
import { TEST_ENV, TEST_TENANTS } from '../setup/test-env';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

const MAIN = TEST_TENANTS.main;

describe('SEC93 LMS hardening (part 2)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  it('L3 a workspace is found only on our own domain; another domain with the same name is "not found"', async () => {
    await http().get('/api/v1/health').set('Host', hostFor(MAIN.subdomain)).set('Accept', 'application/json').expect(200);
    const res = await http().get('/api/v1/health').set('Host', `${MAIN.subdomain}.evil-example.com`).set('Accept', 'application/json').expect(404);
    expect(JSON.stringify(res.body)).toContain('TENANT_NOT_FOUND');
    await http().get('/api/v1/health').set('Host', 'localhost').set('Accept', 'application/json').expect(200);
  });

  it('L7 inviting someone never writes the sign-up token to the log', async () => {
    const lines: string[] = [];
    const keep = (m: unknown) => void lines.push(String(m));
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(keep); // the local email-stub line (log) shows the mail on purpose
    const cookie = cookiesFrom(
      (await http().post('/api/v1/auth/login').set('Host', hostFor(MAIN.subdomain)).send({ email: MAIN.email, password: MAIN.password }).expect(200)).headers['set-cookie'] as unknown as string[],
    );
    await http()
      .post('/api/v1/users')
      .set('Host', hostFor(MAIN.subdomain))
      .set('Cookie', cookie)
      .send({ email: `sec93-${Date.now()}@testco.test`, name: 'SEC93 Invite', roles: ['learner'] })
      .expect(201);
    expect(lines.some((l) => l.includes('accept-invite?token='))).toBe(false);
    jest.restoreAllMocks();
  });

  it('L7 with no mail provider, production never logs the email text; local still does', async () => {
    const lines: string[] = [];
    jest.spyOn(Logger.prototype, 'log').mockImplementation((m: unknown) => void lines.push(String(m)));
    const mail = app.get(MailService);
    const before = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      await mail.send({ to: 'someone@testco.test', subject: 'Reset', text: 'Open https://x/reset?token=SECRET-SEC93', html: '<p>x</p>' } as never);
      expect(lines.join('\n')).not.toContain('SECRET-SEC93');
      process.env.NODE_ENV = 'development';
      await mail.send({ to: 'someone@testco.test', subject: 'Reset', text: 'Open https://x/reset?token=LOCAL-SEC93', html: '<p>x</p>' } as never);
      expect(lines.join('\n')).toContain('LOCAL-SEC93');
    } finally {
      process.env.NODE_ENV = before;
      jest.restoreAllMocks();
    }
  });

  it('L8 a certificate id that clashes with another workspace never changes that workspace\'s public verify row', async () => {
    const db = app.get(DataSource);
    const id = `CERT-SEC93-${Date.now()}`;
    await db.query(`INSERT INTO public.certificate_verification_index (certificate_id_text, tenant_schema, status, expires_at, updated_at) VALUES ($1, 'tenant_owner_sec93', 'active', NULL, now())`, [id]);
    const issuer = app.get(CertificateIssuerService) as unknown as { syncIndex: (m: unknown, c: string, s: string, st: string, e: Date | null) => Promise<void> };
    await issuer.syncIndex(db.manager, id, 'tenant_other_sec93', 'revoked', null);
    const [row] = await db.query(`SELECT tenant_schema, status FROM public.certificate_verification_index WHERE certificate_id_text = $1`, [id]);
    expect(row).toEqual({ tenant_schema: 'tenant_owner_sec93', status: 'active' });
    await issuer.syncIndex(db.manager, id, 'tenant_owner_sec93', 'revoked', null); // its own workspace still can
    const [own] = await db.query(`SELECT status FROM public.certificate_verification_index WHERE certificate_id_text = $1`, [id]);
    expect(own.status).toBe('revoked');
  });

  it('L9 the seed-password dev helper refuses to run on production', () => {
    const root = path.resolve(__dirname, '..', '..');
    const run = spawnSync(process.execPath, ['-r', 'ts-node/register', 'src/database/seeds/seed-password.ts'], {
      cwd: root,
      env: { ...process.env, ...TEST_ENV, NODE_ENV: 'production', TS_NODE_TRANSPILE_ONLY: 'true' },
      encoding: 'utf8',
      timeout: 120_000,
    });
    expect(run.status).toBe(1);
    expect(`${run.stdout}${run.stderr}`).toContain('refuses to run when NODE_ENV=production');
  });
});
