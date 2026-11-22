// test/e2e/admin-enrol-input.e2e-spec.ts
//
// OP89: admin enrol (and its dry run) check the shape of what they are sent before
// touching the database. An empty, malformed or missing id gets a clear 400
// validation_error, never a 500 from a database constraint.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Admin enrol checks its input (OP89)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'enrolinput';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@enrolinput.test', password: 'Admin@12345' };
  let cookie: string;
  let courseId: string;
  let learnerId: string;

  const http = () => request(app.getHttpServer());
  const post = (path: string, body: unknown) =>
    http().post(`/api/v1/admin/${path}`).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body as object);
  const codeOf = (body: { error?: { code?: string }; code?: string }) => body.error?.code ?? body.code;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Enrol Input Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const adminId = (await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`))[0].user_id;
    const login = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    cookie = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
    const [c] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status)
       VALUES ('Input course', 'input-course', 'Short', $1, $1, 'published') RETURNING id`,
      [adminId],
    );
    courseId = c.id;
    const res = await http().post('/api/v1/users').set('Host', hostFor(SUB)).set('Cookie', cookie)
      .send({ email: 'learner@enrolinput.test', name: 'Learner', roles: ['learner'], password: 'Learner@12345', mustChangePassword: false })
      .expect(201);
    learnerId = res.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('EI-01 an empty user id gets 400 validation_error, not 500', async () => {
    const res = await post('enrolments', { course_id: courseId, targets: { user_ids: [null] } });
    expect(res.status).toBe(400);
    expect(codeOf(res.body)).toBe('validation_error');
  });

  it('EI-02 a malformed id, or ids that are not a list, get 400 validation_error', async () => {
    for (const targets of [{ user_ids: ['abc'] }, { department_ids: [42] }, { cohort_ids: 'not-a-list' }]) {
      const res = await post('enrolments', { course_id: courseId, targets });
      expect({ targets, status: res.status, code: codeOf(res.body) }).toEqual({ targets, status: 400, code: 'validation_error' });
    }
  });

  it('EI-03 a missing or malformed course id gets 400 validation_error', async () => {
    for (const course_id of [undefined, null, 'abc']) {
      const res = await post('enrolments', { course_id, targets: { user_ids: [learnerId] } });
      expect({ course_id, status: res.status, code: codeOf(res.body) }).toEqual({ course_id, status: 400, code: 'validation_error' });
    }
    const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM "${SCHEMA}".enrolments`);
    expect(n).toBe(0); // nothing was enrolled into some other course
  });

  it('EI-04 the dry run checks the same way', async () => {
    const res = await post('enrolments/dry-run', { course_id: courseId, targets: { user_ids: [null] } });
    expect(res.status).toBe(400);
    expect(codeOf(res.body)).toBe('validation_error');
  });

  it('EI-05 a correct request still enrols the learner', async () => {
    const res = await post('enrolments', { course_id: courseId, targets: { user_ids: [learnerId] } });
    expect(res.status).toBeLessThan(300);
    const rows = await ds.query(`SELECT user_id FROM "${SCHEMA}".enrolments WHERE course_id = $1`, [courseId]);
    expect(rows.map((r: { user_id: string }) => r.user_id)).toEqual([learnerId]);
  });
});
