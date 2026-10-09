// test/e2e/tenant-auth.e2e-spec.ts
//
// Core multi-tenant safety net: tenant resolution from the Host header, login,
// session cookies, and that a session from one tenant never works on another.
import request from 'supertest';
import { NestExpressApplication } from '@nestjs/platform-express';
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
      expect(res.body.subdomain).toBe(MAIN.subdomain);
      expect(res.body.tenantId).toEqual(expect.any(String));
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
