// test/e2e/notification-stream.e2e-spec.ts
//
// SEC58: the live notification stream (SSE) lives only as long as its session: it closes after
// a logout (or any other end of the session) and stays open across a token renewal.
// The session is checked every SSE_SESSION_CHECK_SEC; 1 second here.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import * as http from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Notification stream ends with its session (SEC58)', () => {
  let app: NestExpressApplication;
  let port = 0;
  const SUB = 'nstream';
  const ADMIN = { email: 'admin@nstream.test', password: 'Admin@12345' };
  const LEARNER = { email: 'learner@nstream.test', password: 'Learner@12345' };
  const TEACHER = { email: 'teacher@nstream.test', password: 'Teacher@12345' };
  const ADMIN_STREAM = '/api/v1/admin/notifications/stream';
  const api = () => request(app.getHttpServer());
  const signIn = async (who: { email: string; password: string } = LEARNER) => {
    const res = await api().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(who).expect(200);
    return { cookie: cookiesFrom(res.headers['set-cookie'] as unknown as string[]), res };
  };

  /** Opens the stream; `closed` settles when the server ends it. */
  const open = (cookie: string, path = '/api/v1/learner/notifications/stream') =>
    new Promise<{ closed: Promise<void> }>((resolve, reject) => {
      const req = http.get(
        { host: '127.0.0.1', port, path, headers: { Host: hostFor(SUB), Cookie: cookie, Accept: 'text/event-stream' } },
        (res) => {
          if (res.statusCode !== 200) return reject(new Error(`stream ${res.statusCode}`));
          res.resume();
          resolve({ closed: new Promise<void>((done) => res.on('end', () => done())) });
        },
      );
      req.on('error', reject);
    });
  const within = <T>(p: Promise<T>, ms: number) =>
    Promise.race([p.then(() => 'closed' as const), new Promise<'open'>((r) => setTimeout(() => r('open'), ms))]);

  beforeAll(async () => {
    process.env.SSE_SESSION_CHECK_SEC = '1';
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    port = (app.getHttpServer().address() as AddressInfo).port;
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Stream Co',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const admin = cookiesFrom((await api().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[]);
    await api().post('/api/v1/users').set('Host', hostFor(SUB)).set('Cookie', admin)
      .send({ email: LEARNER.email, name: 'Learner', roles: ['learner'], password: LEARNER.password, mustChangePassword: false }).expect(201);
    await api().post('/api/v1/users').set('Host', hostFor(SUB)).set('Cookie', admin)
      .send({ email: TEACHER.email, name: 'Teacher', roles: ['instructor', 'learner'], password: TEACHER.password, mustChangePassword: false }).expect(201);
  });

  afterAll(async () => {
    delete process.env.SSE_SESSION_CHECK_SEC;
    await app.close();
  });

  it('NS-01 after a logout the open stream is closed within a few seconds', async () => {
    const { cookie } = await signIn();
    const stream = await open(cookie);
    expect(await within(stream.closed, 1500)).toBe('open');
    await api().post('/api/v1/auth/logout').set('Host', hostFor(SUB)).set('Cookie', cookie).expect((r) => expect([200, 204]).toContain(r.status));
    expect(await within(stream.closed, 4000)).toBe('closed');
  });

  it('NS-02 a token renewal does not close it (the stream follows the session)', async () => {
    const { cookie } = await signIn();
    const stream = await open(cookie);
    const renewed = await api().post('/api/v1/auth/refresh').set('Host', hostFor(SUB)).set('Cookie', cookie).expect(200);
    expect(await within(stream.closed, 3000)).toBe('open');
    // Signing out with the renewed cookies still ends it (and lets the test app close).
    const now = cookiesFrom(renewed.headers['set-cookie'] as unknown as string[]);
    await api().post('/api/v1/auth/logout').set('Host', hostFor(SUB)).set('Cookie', now).expect((r) => expect([200, 204]).toContain(r.status));
    expect(await within(stream.closed, 4000)).toBe('closed');
  });
  it('NS-03 SEC71 the admin stream also closes after a logout', async () => {
    const { cookie } = await signIn(TEACHER);
    const stream = await open(cookie, ADMIN_STREAM);
    expect(await within(stream.closed, 1500)).toBe('open');
    await api().post('/api/v1/auth/logout').set('Host', hostFor(SUB)).set('Cookie', cookie).expect((r) => expect([200, 204]).toContain(r.status));
    expect(await within(stream.closed, 4000)).toBe('closed');
  });

  it('NS-04 SEC71 the admin stream closes when the person loses their admin-app role', async () => {
    const { cookie } = await signIn(TEACHER);
    const stream = await open(cookie, ADMIN_STREAM);
    expect(await within(stream.closed, 1500)).toBe('open');
    const ds = app.get(DataSource);
    await ds.query(`DELETE FROM "tenant_${SUB}".user_roles WHERE role = 'instructor'`);
    try {
      expect(await within(stream.closed, 4000)).toBe('closed');
    } finally {
      await api().post('/api/v1/auth/logout').set('Host', hostFor(SUB)).set('Cookie', cookie);
    }
  });
});
