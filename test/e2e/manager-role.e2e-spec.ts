// test/e2e/manager-role.e2e-spec.ts
//
// LF1: an admin can give the manager role, and the role then works without
// opening anything that is admin-only.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Manager role (LF1)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'mgrrole';
  const ADMIN = { email: 'admin@mgrrole.test', password: 'Admin@12345' };
  const PASSWORD = 'Member@12345';

  const http = () => request(app.getHttpServer());
  const login = (email: string, password: string) =>
    http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password });
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
  });
  const signIn = async (email: string, password = PASSWORD) =>
    as(cookiesFrom((await login(email, password).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof as>;

  const add = async (email: string, roles: string[]) =>
    (await admin.post('/api/v1/users', { email, name: email.split('@')[0], roles, password: PASSWORD, mustChangePassword: false }).expect(201)).body.id as string;
  const auditRoles = async (action: string, id: string) =>
    (await ds.query(`SELECT details FROM "tenant_${SUB}".audit_logs WHERE action = $1 AND entity_id = $2`, [action, id]))
      .map((r: { details: { role?: string } }) => r.details.role);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Manager Role Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('M-01 an admin can add a person as a manager, and the role shows and can be filtered', async () => {
    const id = await add('first.manager@mgrrole.test', ['manager']);
    const detail = await admin.get(`/api/v1/users/${id}`).expect(200);
    expect(detail.body.roles).toEqual(expect.arrayContaining(['manager', 'learner']));
    const list = await admin.get('/api/v1/users?role=manager').expect(200);
    expect(list.body.items.map((u: { id: string }) => u.id)).toContain(id);
    expect(list.body.items.find((u: { id: string }) => u.id === id).roles).toContain('manager');
  });

  it('M-02 saving a manager with the role keeps it; leaving it out removes it; both are audited', async () => {
    const id = await add('edit.manager@mgrrole.test', ['learner']);
    await admin.patch(`/api/v1/users/${id}`, { roles: ['learner', 'manager'] }).expect(200);
    expect(await auditRoles('user.role_assigned', id)).toContain('manager');

    const kept = await admin.patch(`/api/v1/users/${id}`, { name: 'Renamed', roles: ['learner', 'manager'] }).expect(200);
    expect(kept.body.roles).toContain('manager');
    expect(await auditRoles('user.role_removed', id)).not.toContain('manager');

    const removed = await admin.patch(`/api/v1/users/${id}`, { roles: ['learner'] }).expect(200);
    expect(removed.body.roles).not.toContain('manager');
    expect(await auditRoles('user.role_removed', id)).toContain('manager');
  });

  it('M-03 the import sheet accepts the word manager', async () => {
    const email = 'imported.manager@mgrrole.test';
    await admin.post('/api/v1/users/import', { rows: [{ name: 'Imported', email, password: PASSWORD, role: 'manager' }] }).expect(200);
    const list = await admin.get('/api/v1/users?role=manager').expect(200);
    expect(list.body.items.map((u: { name: string }) => u.name)).toContain('Imported');
  });

  it('M-04 a real manager sees their team and the lookups their filters need', async () => {
    const managerId = await add('team.manager@mgrrole.test', ['manager']);
    const reportId = await add('team.report@mgrrole.test', ['learner']);
    await admin.post('/api/v1/users/bulk-action', { user_ids: [reportId], action: 'change_manager', params: { manager_id: managerId } }).expect(200);

    const manager = await signIn('team.manager@mgrrole.test');
    await manager.get('/api/v1/admin/my-team/dashboard').expect(200);
    const team = await manager.get('/api/v1/admin/my-team/direct-reports').expect(200);
    expect(JSON.stringify(team.body)).toContain(reportId);
    await manager.get('/api/v1/departments').expect(200);
    await manager.get('/api/v1/admin/categories').expect(200);
    await manager.get('/api/v1/admin/enrol/courses').expect(200);
    await manager.get(`/api/v1/users/${reportId}`).expect(403);
  });

  it('M-05 a manager gets no admin powers from the new lookups', async () => {
    await add('limited.manager@mgrrole.test', ['manager']);
    const manager = await signIn('limited.manager@mgrrole.test');
    await manager.get('/api/v1/users').expect(403);
    await manager.post('/api/v1/users', { email: 'x@mgrrole.test', name: 'X', roles: ['tenant_admin'] }).expect(403);
    await manager.post('/api/v1/departments', { name: 'Not allowed' }).expect(403);
    await manager.get('/api/v1/cohorts').expect(403);
    await manager.get('/api/v1/admin/courses').expect(403);
  });

  it('M-07 OP157 the My Team dashboard counts the same team as the roster (active people only)', async () => {
    const managerId = await add('count.manager@mgrrole.test', ['manager']);
    const a1 = await add('count.a1@mgrrole.test', ['learner']);
    const a2 = await add('count.a2@mgrrole.test', ['learner']);
    const gone = await add('count.gone@mgrrole.test', ['learner']);
    const invited = (await admin.post('/api/v1/users', { email: 'count.invited@mgrrole.test', name: 'Invited', roles: ['learner'] }).expect(201)).body.id as string;
    await admin.post('/api/v1/users/bulk-action', { user_ids: [a1, a2, gone, invited], action: 'change_manager', params: { manager_id: managerId } }).expect(200);
    await admin.post(`/api/v1/users/${gone}/deactivate`).expect(200);

    const manager = await signIn('count.manager@mgrrole.test');
    const dash = await manager.get('/api/v1/admin/my-team/dashboard').expect(200);
    const roster = await manager.get('/api/v1/admin/my-team').expect(200);
    expect(roster.body.pagination.total).toBe(2);
    expect(dash.body.team_size).toBe(2);
  });

  it('DD-02 OP194 the Enrol team course list gives each course its Default due date (null when none)', async () => {
    const owner = (await ds.query(`SELECT user_id FROM "tenant_${SUB}".user_roles WHERE role = 'tenant_admin' LIMIT 1`))[0].user_id;
    await ds.query(
      `INSERT INTO "tenant_${SUB}".courses (title, slug, short_description, owner_id, created_by, status, default_due_date_offset_days)
       VALUES ('Due default course', 'due-default-course', 'Short', $1, $1, 'published', 21),
              ('No default course', 'no-default-course', 'Short', $1, $1, 'published', NULL)`,
      [owner],
    );
    await add('due.manager@mgrrole.test', ['manager']);
    const manager = await signIn('due.manager@mgrrole.test');
    const rows = (await manager.get('/api/v1/admin/enrol/courses?search=default course').expect(200)).body.data as Array<{ title: string; default_due_date_offset_days: number | null }>;
    expect(rows.find((r) => r.title === 'Due default course')?.default_due_date_offset_days).toBe(21);
    expect(rows.find((r) => r.title === 'No default course')).toHaveProperty('default_due_date_offset_days', null);
  });

  it('OP244-E1 the Enrol team course list leaves out a deleted course (list, count and search); enrolling into it is refused', async () => {
    const owner = (await ds.query(`SELECT user_id FROM "tenant_${SUB}".user_roles WHERE role = 'tenant_admin' LIMIT 1`))[0].user_id;
    const [kept, gone] = await ds.query(
      `INSERT INTO "tenant_${SUB}".courses (title, slug, short_description, owner_id, created_by, status)
       VALUES ('Op244 live course', 'op244-live-course', 'Short', $1, $1, 'published'),
              ('Op244 deleted course', 'op244-deleted-course', 'Short', $1, $1, 'published')
       RETURNING id`,
      [owner],
    );
    await admin.delete(`/api/v1/admin/courses/${gone.id}?confirm=delete`).expect(204);
    const learnerId = await add('op244.learner@mgrrole.test', ['learner']);
    const managerId = await add('op244.manager@mgrrole.test', ['manager']);
    await ds.query(`UPDATE "tenant_${SUB}".users SET manager_id = $1 WHERE id = $2`, [managerId, learnerId]);
    const manager = await signIn('op244.manager@mgrrole.test');

    const res = (await manager.get('/api/v1/admin/enrol/courses?search=op244').expect(200)).body;
    expect(res.data.map((r: { course_id: string }) => r.course_id)).toEqual([kept.id]);
    expect(res.pagination.total).toBe(1);
    // The server already refuses it (Course.deletedAt is a soft-delete column); kept as a guard.
    await manager.post('/api/v1/admin/enrol/team/dry-run', { course_id: gone.id, user_ids: [learnerId], due_date_mode: 'none' }).expect(404);
  });

  it('M-06 a plain learner still cannot use the manager lookups or screens', async () => {
    await add('plain.learner@mgrrole.test', ['learner']);
    const learner = await signIn('plain.learner@mgrrole.test');
    await learner.get('/api/v1/departments').expect(403);
    await learner.get('/api/v1/admin/my-team/dashboard').expect(403);
  });
});
