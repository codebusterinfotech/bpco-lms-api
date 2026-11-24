// test/e2e/audit-read.e2e-spec.ts
//
// OP71 (DEC-186) part 3: reading the audit log. Admins see both tabs whole; an instructor sees
// "Changes" of their own courses only; a manager sees "Sign-in activity" of their team only;
// the workspace never gets the IP; our super admin (internal API) gets everything with the IP.
// A nightly job removes changes after 2 years and sign-ins after 1 year.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { AuditRetentionService } from '../../src/modules/audit/audit-retention.service';
import { cookiesFrom, createTestApp, hostFor, signedInternal, testCategoryId, useInternalTestKey } from './helpers';

describe('Audit log: reading (OP71 part 3)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let tenantId = '';
  const SUB = 'auditread';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@auditread.test', password: 'Admin@12345' };
  const PW = 'Person@12345';
  const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  const ids: Record<string, string> = {};
  const cookies: Record<string, string> = {};
  let ownCourse = '';
  let otherCourse = '';

  const http = () => request(app.getHttpServer());
  const get = (who: string, path: string, q: Record<string, string> = {}) =>
    http().get(`/api/v1/admin/audit-logs${path}`).query(q).set('Host', hostFor(SUB)).set('Cookie', cookies[who]);
  const login = (email: string, password: string) =>
    http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).set('User-Agent', UA).set('X-Forwarded-For', '49.36.10.20').send({ email, password });
  const signIn = async (email: string, password: string) =>
    cookiesFrom((await login(email, password).expect(200)).headers['set-cookie'] as unknown as string[]);
  const course = async (who: string, title: string) =>
    (
      await http()
        .post('/api/v1/admin/courses')
        .set('Host', hostFor(SUB))
        .set('Cookie', cookies[who])
        .send({ category_id: await testCategoryId(app, SUB), title, short_description: 'Short' })
        .expect(201)
    ).body.id as string;
  const person2 = async (key: string, name: string, roles: string[]) =>
    http()
      .post('/api/v1/users')
      .set('Host', hostFor(SUB))
      .set('Cookie', cookies.admin)
      .send({ email: `${key}@auditread.test`, name, roles, password: PW, mustChangePassword: false })
      .expect(201);

  beforeAll(async () => {
    useInternalTestKey();
    app = await createTestApp();
    ds = app.get(DataSource);
    const t = await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Audit Read Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Asha Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    tenantId = t.id;
    cookies.admin = await signIn(ADMIN.email, ADMIN.password);
    const person = async (key: string, name: string, roles: string[]) => {
      ids[key] = (
        await http()
          .post('/api/v1/users')
          .set('Host', hostFor(SUB))
          .set('Cookie', cookies.admin)
          .send({ email: `${key}@auditread.test`, name, roles, password: PW, mustChangePassword: false })
          .expect(201)
      ).body.id;
    };
    await person('ira', 'Ira Instructor', ['instructor']);
    await person('anil', 'Anil Manager', ['manager']);
    await person('meera', 'Meera Team', ['learner']);
    await person('omar', 'Omar Other', ['learner']);
    await ds.query(`UPDATE "${SCHEMA}".users SET manager_id = $1 WHERE id = $2`, [ids.anil, ids.meera]);

    for (const k of ['ira', 'anil', 'meera', 'omar']) cookies[k] = await signIn(`${k}@auditread.test`, PW);
    await login('meera@auditread.test', 'Wrong@12345').expect(401);
    await login('omar@auditread.test', 'Wrong@12345').expect(401);

    ownCourse = await course('ira', 'Ira Course');
    otherCourse = await course('admin', 'Admin Course');
  });

  afterAll(async () => {
    await app.close();
  });

  it('RD-01 an admin sees both tabs whole, with the device and never the IP', async () => {
    const changes = (await get('admin', '').expect(200)).body.data as Array<Record<string, unknown>>;
    expect(changes.map((r) => r.course_id)).toEqual(expect.arrayContaining([ownCourse, otherCourse]));
    const signIns = (await get('admin', '/sign-ins').expect(200)).body.data as Array<Record<string, unknown>>;
    const people = signIns.map((r) => r.user_id);
    expect(people).toEqual(expect.arrayContaining([ids.meera, ids.omar, ids.ira]));
    for (const r of [...changes, ...signIns]) {
      expect(r).not.toHaveProperty('ip_address');
      expect(r).not.toHaveProperty('user_agent');
    }
    expect(signIns.find((r) => r.user_id === ids.meera && r.result === 'success')).toMatchObject({ device: 'Safari on iPhone / iPad', person: 'Meera Team' });
  });

  it('RD-02 an instructor sees "Changes" of their own courses only, and no sign-ins', async () => {
    const rows = (await get('ira', '').expect(200)).body.data as Array<Record<string, unknown>>;
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.course_id))).toEqual(new Set([ownCourse]));
    // SEC78: the instructor sees who by name and role, never an email address.
    for (const r of rows) expect(r.actor_email).toBeNull();
    expect(rows.some((r) => r.actor)).toBe(true);
    await get('ira', '/sign-ins').expect(403);
  });

  it('RD-03 a manager sees "Sign-in activity" of their team only, and no changes', async () => {
    const rows = (await get('anil', '/sign-ins').expect(200)).body.data as Array<Record<string, unknown>>;
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.user_id))).toEqual(new Set([ids.meera]));
    for (const r of rows) expect(r).not.toHaveProperty('ip_address');
    await get('anil', '').expect(403);
  });

  it('RD-04 a learner sees neither tab', async () => {
    await get('meera', '').expect(403);
    await get('meera', '/sign-ins').expect(403);
  });

  it('RD-05 filters: one person, failed only, one event', async () => {
    const failed = (await get('admin', '/sign-ins', { result: 'failed' }).expect(200)).body.data as Array<Record<string, unknown>>;
    expect(failed.length).toBeGreaterThanOrEqual(2);
    expect(failed.every((r) => r.result === 'failed')).toBe(true);
    const meera = (await get('admin', '/sign-ins', { user_id: ids.meera, event: 'sign_in' }).expect(200)).body.data as Array<Record<string, unknown>>;
    expect(meera.map((r) => r.result).sort()).toEqual(['failed', 'success']);
    const byName = (await get('admin', '/sign-ins', { q: 'Omar' }).expect(200)).body.data as Array<Record<string, unknown>>;
    expect(new Set(byName.map((r) => r.user_id))).toEqual(new Set([ids.omar]));
    const iraChanges = (await get('admin', '', { user_id: ids.ira }).expect(200)).body.data as Array<Record<string, unknown>>;
    expect(iraChanges.length).toBeGreaterThan(0);
    expect(iraChanges.every((r) => r.user_id === ids.ira && r.actor_role === 'instructor')).toBe(true);
  });

  it('RD-06 our super admin (internal API) reads both tabs with the IP, and our platform log', async () => {
    const changes = (await signedInternal(app, 'GET', `/api/v1/internal/workspaces/${tenantId}/audit-logs`).expect(200)).body.data;
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0]).toHaveProperty('ip_address');
    const signIns = (await signedInternal(app, 'GET', `/api/v1/internal/workspaces/${tenantId}/sign-ins?result=failed`).expect(200)).body.data;
    expect(signIns.find((r: { user_id: string }) => r.user_id === ids.omar)).toMatchObject({ ip_address: '49.36.10.20', reason: 'wrong_password' });

    await http().post('/api/v1/auth/central-login').set('Host', 'localhost').set('X-Forwarded-For', '198.51.100.7').send({ email: 'ghost@auditread.test', password: 'Wrong@12345' }).expect(401);
    const platform = (await signedInternal(app, 'GET', '/api/v1/internal/workspaces/platform-sign-ins?q=gh').expect(200)).body.data;
    expect(platform[0]).toMatchObject({ reason: 'no_user', ip_address: '198.51.100.7' });

    await signedInternal(app, 'GET', '/api/v1/internal/workspaces/00000000-0000-4000-8000-000000000000/audit-logs').expect(404);
  });

  it('RD-08 the page fields: email and course of a change, event groups, "locked after this try", empty scope', async () => {
    const lesson = (await get('admin', '', { user_id: ids.ira }).expect(200)).body.data as Array<Record<string, unknown>>;
    expect(lesson.find((r) => r.course_id === ownCourse)).toMatchObject({ actor_email: 'ira@auditread.test', course_title: 'Ira Course' });

    const omar = await signIn('omar@auditread.test', PW);
    const signOuts = await http().post('/api/v1/auth/logout').set('Host', hostFor(SUB)).set('Cookie', omar);
    expect(signOuts.status).toBeLessThan(300);
    const group = (await get('admin', '/sign-ins', { group: 'sign_out', user_id: ids.omar }).expect(200)).body.data as Array<Record<string, unknown>>;
    expect(group.length).toBeGreaterThan(0);
    expect(group.every((r) => ['sign_out', 'sign_out_all', 'session_ended'].includes(r.event as string))).toBe(true);
    await get('admin', '/sign-ins', { group: 'nope' }).expect(400);

    for (let i = 0; i < 5; i++) await login('omar@auditread.test', 'Wrong@12345');
    const failed = (await get('admin', '/sign-ins', { user_id: ids.omar, result: 'failed' }).expect(200)).body.data as Array<Record<string, unknown>>;
    const wrong = failed.filter((r) => r.reason === 'wrong_password');
    expect(wrong[0].locked_after).toBe(true); // newest wrong password: the one that locked
    expect(wrong.slice(1).every((r) => r.locked_after === false)).toBe(true);

    expect((await get('admin', '/sign-ins').expect(200)).body.scope_empty).toBe(false);
    expect((await get('anil', '/sign-ins').expect(200)).body.scope_empty).toBe(false);
    await person2('noteam', 'No Team', ['manager']);
    const noTeam = await signIn('noteam@auditread.test', PW);
    const res = await http().get('/api/v1/admin/audit-logs/sign-ins').set('Host', hostFor(SUB)).set('Cookie', noTeam).expect(200);
    expect(res.body).toMatchObject({ data: [], scope_empty: true });
  });

  it('RD-07 the nightly clean-up: changes after 2 years, sign-ins after 1 year, the platform log after 1 year', async () => {
    await ds.query(
      `INSERT INTO "${SCHEMA}".audit_logs (action, category, entity_label, created_at)
       VALUES ('old.change', 'org', 'old', now() - interval '25 months'), ('kept.change', 'org', 'kept', now() - interval '23 months')`,
    );
    await ds.query(
      `INSERT INTO "${SCHEMA}".sign_in_events (event, result, occurred_at, email_masked)
       VALUES ('sign_in', 'failed', now() - interval '13 months', 'old•••@x.test'), ('sign_in', 'failed', now() - interval '11 months', 'kep•••@x.test')`,
    );
    await ds.query(
      `INSERT INTO public.platform_sign_in_events (event, result, occurred_at, email_masked)
       VALUES ('sign_in', 'failed', now() - interval '13 months', 'old•••@p.test'), ('sign_in', 'failed', now() - interval '11 months', 'kep•••@p.test')`,
    );

    const totals = await app.get(AuditRetentionService).run();
    expect(totals.changes).toBeGreaterThanOrEqual(1);
    expect(totals.signIns).toBeGreaterThanOrEqual(1);
    expect(totals.platform).toBeGreaterThanOrEqual(1);

    const labels = (await ds.query(`SELECT entity_label FROM "${SCHEMA}".audit_logs WHERE action IN ('old.change', 'kept.change')`)).map((r: { entity_label: string }) => r.entity_label);
    expect(labels).toEqual(['kept']);
    const tenantLeft = (await ds.query(`SELECT email_masked FROM "${SCHEMA}".sign_in_events WHERE email_masked LIKE '%@x.test'`)).map((r: { email_masked: string }) => r.email_masked);
    expect(tenantLeft).toEqual(['kep•••@x.test']);
    const platformLeft = (await ds.query(`SELECT email_masked FROM public.platform_sign_in_events WHERE email_masked LIKE '%@p.test'`)).map((r: { email_masked: string }) => r.email_masked);
    expect(platformLeft).toEqual(['kep•••@p.test']);
  });
});
