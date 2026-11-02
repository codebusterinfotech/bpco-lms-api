// test/e2e/origin-check.e2e-spec.ts
//
// SEC51: workspace addresses are "same site" to each other, so cookies alone cannot tell
// a sibling page from the workspace's own. No address is trusted for cross-address calls,
// and a change sent from a page on another address is refused before it reaches a route.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { createTestApp, hostFor } from './helpers';

describe('Changes only from the workspace\'s own pages (SEC51)', () => {
  let app: NestExpressApplication;
  const SUB = 'origincheck';
  const login = (origin?: string) => {
    const r = request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Host', hostFor(SUB))
      .send({ email: 'admin@origincheck.test', password: 'Wrong@12345' });
    return origin ? r.set('Origin', origin) : r;
  };
  const own = () => `http://${hostFor(SUB).split(':')[0]}`;

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Origin Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: 'admin@origincheck.test',
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('O-01 a change from another address is refused before it reaches the route', async () => {
    for (const origin of ['http://other.localtest.me', 'https://evil.elevityhub.com', 'null', 'not a url']) {
      const res = await login(origin).expect(403);
      expect(res.body.code).toBe('ORIGIN_NOT_ALLOWED');
    }
  });

  it('O-02 the workspace\'s own page (any port) and server calls with no page address go through', async () => {
    await login(own()).expect(401);
    await login(`${own()}:4200`).expect(401);
    await login().expect(401);
  });

  it('O-03 no other address is allowed to read answers', async () => {
    const pre = await request(app.getHttpServer())
      .options('/api/v1/me')
      .set('Host', hostFor(SUB))
      .set('Origin', 'https://evil.elevityhub.com')
      .set('Access-Control-Request-Method', 'GET');
    expect(pre.headers['access-control-allow-origin']).toBeUndefined();
    expect(pre.headers['access-control-allow-credentials']).toBeUndefined();
    const get = await request(app.getHttpServer()).get('/api/v1/health').set('Host', hostFor(SUB)).set('Origin', 'https://evil.elevityhub.com');
    expect(get.headers['access-control-allow-origin']).toBeUndefined();
  });
});
