// test/e2e/course-reorder.e2e-spec.ts
//
// SEC62 / DEC-78: the workspace's "Custom order" of courses. An admin orders every course;
// an instructor orders only the courses they own or collaborate on, inside the positions
// those courses already hold, so everyone else's courses keep their places.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Course order (SEC62)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'reorderco';
  const ADMIN = { email: 'admin@reorderco.test', password: 'Admin@12345' };
  const INS1 = { email: 'ins1@reorderco.test', password: 'Instr@12345' };
  const INS2 = { email: 'ins2@reorderco.test', password: 'Instr@12345' };
  const ids: Record<'A' | 'B' | 'C' | 'D', string> = { A: '', B: '', C: '', D: '' };
  const cookies: Record<string, string> = {};

  const api = () => request(app.getHttpServer());
  const signIn = async (u: { email: string; password: string }) =>
    cookiesFrom((await api().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(u).expect(200)).headers['set-cookie'] as unknown as string[]);
  const course = async (cookie: string, title: string) =>
    (await api().post('/api/v1/admin/courses').set('Host', hostFor(SUB)).set('Cookie', cookie).send({ category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body.id as string;
  const reorder = (cookie: string, order: string[]) =>
    api().patch('/api/v1/admin/courses/reorder').set('Host', hostFor(SUB)).set('Cookie', cookie).send({ order });
  const positions = async () => {
    const rows: Array<{ id: string; sort_order: number }> = await ds.query(`SELECT id, sort_order FROM "tenant_${SUB}".courses`);
    const at = new Map(rows.map((r) => [r.id, r.sort_order]));
    return { A: at.get(ids.A), B: at.get(ids.B), C: at.get(ids.C), D: at.get(ids.D) };
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Reorder Co',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookies.admin = await signIn(ADMIN);
    for (const [u, name] of [[INS1, 'Instructor One'], [INS2, 'Instructor Two']] as const) {
      await api().post('/api/v1/users').set('Host', hostFor(SUB)).set('Cookie', cookies.admin)
        .send({ email: u.email, name, roles: ['instructor'], password: u.password, mustChangePassword: false }).expect(201);
    }
    cookies.ins1 = await signIn(INS1);
    cookies.ins2 = await signIn(INS2);
    ids.A = await course(cookies.admin, 'Admin course');
    ids.B = await course(cookies.ins1, 'Instructor one: B');
    ids.C = await course(cookies.ins1, 'Instructor one: C');
    ids.D = await course(cookies.ins2, 'Instructor two: D');
    await reorder(cookies.admin, [ids.A, ids.B, ids.C, ids.D]).expect(200);
  });

  afterAll(async () => {
    await app.close();
  });

  it('an admin sets the order of every course', async () => {
    expect(await positions()).toEqual({ A: 0, B: 1, C: 2, D: 3 });
  });

  it("an instructor's reorder moves only their own courses, inside their own places", async () => {
    // The instructor also names the admin's and the other instructor's courses: ignored.
    await reorder(cookies.ins1, [ids.D, ids.C, ids.A, ids.B]).expect(200);
    expect(await positions()).toEqual({ A: 0, B: 2, C: 1, D: 3 });
  });

  it("an instructor cannot move a course that is not theirs at all", async () => {
    await reorder(cookies.ins2, [ids.A, ids.B, ids.C]).expect(200);
    expect(await positions()).toEqual({ A: 0, B: 2, C: 1, D: 3 });
  });
});
