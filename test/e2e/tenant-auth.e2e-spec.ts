// test/e2e/tenant-auth.e2e-spec.ts
//
// Core multi-tenant safety net: tenant resolution from the Host header, login,
// session cookies, and that a session from one tenant never works on another.
import request from 'supertest';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { TEST_TENANTS } from '../setup/test-env';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

const MAIN = TEST_TENANTS.main;
const OTHER = TEST_TENANTS.other;

describe('Tenant resolution and authentication', () => {
  let app: NestExpressApplication;
  let mainCookies = '';

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  describe('tenant resolution', () => {
    it('resolves the tenant from the subdomain', async () => {
      const res = await http()
        .get('/api/v1/health')
        .set('Host', hostFor(MAIN.subdomain))
        .set('Accept', 'application/json')
        .expect(200);
      expect(res.body.workspace).toBe(true);
    });

    it('SEC63 the open health answer never shows the workspace internal ID (data or page)', async () => {
      const [{ id }] = await app.get(DataSource).query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [MAIN.subdomain]);
      const json = await http().get('/api/v1/health').set('Host', hostFor(MAIN.subdomain)).set('Accept', 'application/json').expect(200);
      expect(JSON.stringify(json.body)).not.toContain(id);
      expect(json.body).not.toHaveProperty('tenantId');
      expect(json.body).not.toHaveProperty('subdomain');
      const page = await http().get('/api/v1/health').set('Host', hostFor(MAIN.subdomain)).set('Accept', 'text/html').expect(200);
      expect(page.text).not.toContain(id);
      expect(page.text).toContain('Found');
    });

    it('returns 404 TENANT_NOT_FOUND for an unknown subdomain', async () => {
      const res = await http()
        .get('/api/v1/health')
        .set('Host', hostFor('doesnotexist'))
        .set('Accept', 'application/json')
        .expect(404);
      expect(JSON.stringify(res.body)).toContain('TENANT_NOT_FOUND');
    });
  });

  describe('login', () => {
    it('rejects a wrong password with 401', async () => {
      const res = await http()
        .post('/api/v1/auth/login')
        .set('Host', hostFor(MAIN.subdomain))
        .send({ email: MAIN.email, password: 'Wrong@12345' })
        .expect(401);
      expect(JSON.stringify(res.body)).toContain('AUTH_INVALID_CREDENTIALS');
    });

    it('logs in the tenant admin and sets both session cookies', async () => {
      const res = await http()
        .post('/api/v1/auth/login')
        .set('Host', hostFor(MAIN.subdomain))
        .send({ email: MAIN.email, password: MAIN.password })
        .expect((r) => expect([200, 201]).toContain(r.status));
      const raw = res.headers['set-cookie'] as unknown as string[];
      expect(raw.join(';')).toContain('elevity_auth=');
      expect(raw.join(';')).toContain('elevity_refresh=');
      expect(raw.join(';').toLowerCase()).toContain('httponly');
      expect(res.body.redirectTo).toBe('/admin');
      mainCookies = cookiesFrom(raw);
    });

    it('returns the signed-in user from /me', async () => {
      const res = await http()
        .get('/api/v1/me')
        .set('Host', hostFor(MAIN.subdomain))
        .set('Cookie', mainCookies)
        .expect(200);
      expect(res.body.user.email).toBe(MAIN.email);
    });

    it('rejects /me without a session', async () => {
      await http().get('/api/v1/me').set('Host', hostFor(MAIN.subdomain)).expect(401);
    });
  });

  describe('cross-tenant isolation', () => {
    it('does not accept a session from tenant A on tenant B', async () => {
      await http()
        .get('/api/v1/me')
        .set('Host', hostFor(OTHER.subdomain))
        .set('Cookie', mainCookies)
        .expect(401);
    });

    it("does not log in tenant B's admin on tenant A", async () => {
      await http()
        .post('/api/v1/auth/login')
        .set('Host', hostFor(MAIN.subdomain))
        .send({ email: OTHER.email, password: OTHER.password })
        .expect(401);
    });
  });
});
