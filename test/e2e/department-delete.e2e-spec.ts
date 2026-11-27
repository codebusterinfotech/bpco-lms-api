// test/e2e/department-delete.e2e-spec.ts
//
// LF69 (user 2026-11-09: b, 1a, 2a): an admin deletes a department and chooses where its
// people go (another department or no department). The department is hidden, not erased:
// gone from lists and pickers, its name can be used again, and past enrolments keep it as
// "<name> (deleted)".
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Delete a department (LF69)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'deptdelete';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@deptdelete.test', password: 'Admin@12345' };
  const PW = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  let n = 0;

  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;
  const dept = async (name: string) => (await admin.post('/api/v1/departments', { name }).expect(201)).body.id as string;
  const person = async (departmentId: string | null) => {
    n += 1;
    return (await admin.post('/api/v1/users', {
      email: `p${n}@deptdelete.test`, name: `Person ${n}`, roles: ['learner'], password: PW, mustChangePassword: false,
      ...(departmentId ? { departmentId } : {}),
    }).expect(201)).body.id as string;
  };
  const deptOf = async (userId: string) =>
    (await ds.query(`SELECT department_id FROM "${SCHEMA}".users WHERE id = $1`, [userId]))[0].department_id as string | null;
  // OP157: the count the Departments screen shows (counted live by the API).
  const countOf = async (id: string) => (await admin.get(`/api/v1/departments/${id}`).expect(200)).body.userCount as number;
  const peopleIn = async (id: string) =>
    Number((await ds.query(`SELECT COUNT(*)::int n FROM "${SCHEMA}".users WHERE department_id = $1`, [id]))[0].n);
  const listNames = async () => (await admin.get('/api/v1/departments').expect(200)).body.items.map((d: { name: string }) => d.name);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Dept Delete Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    await app.close();
  });

  it('DD-01 an empty department is deleted and gone from the list', async () => {
    const id = await dept('Empty one');
    await admin.delete(`/api/v1/departments/${id}`).expect(204);
    expect(await listNames()).not.toContain('Empty one');
    await admin.get(`/api/v1/departments/${id}`).expect(404);
  });

  it('DD-02 a department with people needs a place to move them', async () => {
    const id = await dept('Has people');
    await person(id);
    const res = await admin.delete(`/api/v1/departments/${id}`).expect(409);
    expect(code(res)).toBe('department_has_people');
    expect(res.body.details ?? res.body.error?.details).toMatchObject({ people: 1 });
    expect(await listNames()).toContain('Has people');
  });

  it('DD-03 people move to the chosen department; both counts are right', async () => {
    const from = await dept('Sales');
    const to = await dept('Marketing');
    const a = await person(from);
    const b = await person(from);
    await admin.delete(`/api/v1/departments/${from}?move_to=${to}`).expect(204);
    expect(await deptOf(a)).toBe(to);
    expect(await deptOf(b)).toBe(to);
    expect(await countOf(to)).toBe(2);
    expect(await peopleIn(from)).toBe(0);
    const [log] = await ds.query(`SELECT details FROM "${SCHEMA}".audit_logs WHERE action = 'department.deleted' AND entity_id = $1`, [from]);
    expect(log.details).toMatchObject({ moved: 2, moved_to: 'Marketing' });
  });

  it('DD-04 people can be moved to no department', async () => {
    const from = await dept('Only one');
    const a = await person(from);
    await admin.delete(`/api/v1/departments/${from}?move_to=none`).expect(204);
    expect(await deptOf(a)).toBeNull();
  });

  it('DD-05 refuses moving to itself, to a deleted department, or to one that does not exist', async () => {
    const from = await dept('Keep me');
    await person(from);
    const gone = await dept('Gone');
    await admin.delete(`/api/v1/departments/${gone}`).expect(204);
    for (const target of [from, gone, '00000000-0000-0000-0000-000000000000']) {
      const res = await admin.delete(`/api/v1/departments/${from}?move_to=${target}`).expect(400);
      expect(code(res)).toBe('department_move_target_invalid');
    }
    expect(await listNames()).toContain('Keep me');
  });

  it('DD-06 the name can be used again after delete', async () => {
    const id = await dept('Reused');
    await admin.delete(`/api/v1/departments/${id}`).expect(204);
    await admin.post('/api/v1/departments', { name: 'Reused' }).expect(201);
  });

  it('DD-07 people cannot be put in a deleted department', async () => {
    const id = await dept('Closed');
    await admin.delete(`/api/v1/departments/${id}`).expect(204);
    const u = await person(null);
    const res = await admin.patch(`/api/v1/users/${u}`, { departmentId: id });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await deptOf(u)).toBeNull();
  });

  it('DD-08 past enrolments keep the department name, marked as deleted', async () => {
    const from = await dept('Finance');
    const p = await person(from);
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Dept course', short_description: 'x' }).expect(201)).body;
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, source_department_id, status) VALUES ($1, $2, 'department', $3, 'active') RETURNING id`,
      [p, course.id, from],
    );
    await admin.delete(`/api/v1/departments/${from}?move_to=none`).expect(204);
    const res = await admin.get(`/api/v1/admin/courses/${course.id}/enrolments`).expect(200);
    const row = (res.body.items ?? res.body.data ?? res.body).find((r: { id: string }) => r.id === e.id);
    expect(JSON.stringify(row)).toContain('Finance (deleted)');
  });

  it('DD-10 OP157 the count is everyone not deactivated, through invite, bulk transfer, deactivate and reactivate', async () => {
    const d1 = await dept('Count One');
    const d2 = await dept('Count Two');
    const active = await person(d1);
    const invited = (await admin.post('/api/v1/users', {
      email: 'invited@deptdelete.test', name: 'Invited Person', roles: ['learner'], departmentId: d1,
    }).expect(201)).body.id as string;
    expect(await countOf(d1)).toBe(2);

    await admin.post('/api/v1/users/bulk-action', { user_ids: [active, invited], action: 'transfer_department', params: { department_id: d2 } }).expect(200);
    expect(await countOf(d1)).toBe(0);
    expect(await countOf(d2)).toBe(2);

    await admin.post(`/api/v1/users/${active}/deactivate`).expect(200);
    expect(await countOf(d2)).toBe(1);
    await admin.post(`/api/v1/users/${active}/reactivate`).expect(200);
    expect(await countOf(d2)).toBe(2);

    const listed = (await admin.get('/api/v1/departments?sort=userCount:desc').expect(200)).body.items as Array<{ id: string; userCount: number }>;
    expect(listed.find((d) => d.id === d2)?.userCount).toBe(2);
    expect(listed.find((d) => d.id === d1)?.userCount).toBe(0);
    expect(listed.findIndex((d) => d.id === d2)).toBeLessThan(listed.findIndex((d) => d.id === d1));
  });

  it('DD-09 only admins can delete', async () => {
    const id = await dept('Protected');
    await admin.post('/api/v1/users', { email: 'mgr@deptdelete.test', name: 'Manager', roles: ['learner', 'manager'], password: PW, mustChangePassword: false }).expect(201);
    const manager = await signIn('mgr@deptdelete.test', PW);
    await manager.delete(`/api/v1/departments/${id}`).expect(403);
    expect(await listNames()).toContain('Protected');
  });
});
