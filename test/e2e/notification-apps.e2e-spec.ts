// test/e2e/notification-apps.e2e-spec.ts
//
// LF7: each notice type is listed in public.notification_event_types with a default_recipient,
// the learner bell shows only learner notices and the admin bell only admin notices, and the
// learner notices link to pages that exist in the learner app.
import * as fs from 'fs';
import * as path from 'path';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { SENT_NOTICES } from '../../src/modules/notifications/sent-notices';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

/** Every eventKey: '...' the API source sends. */
function eventKeysInSource(dir: string, found = new Set<string>()): Set<string> {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) eventKeysInSource(p, found);
    else if (p.endsWith('.ts') && !p.endsWith('.spec.ts')) {
      for (const m of fs.readFileSync(p, 'utf-8').matchAll(/eventKey: '([a-z0-9_]+)'/g)) found.add(m[1]);
    }
  }
  return found;
}

describe('Notices go to the right app with working links (LF7)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'notifapps';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@notifapps.test', password: 'Admin@12345' };
  let adminId: string;
  let cookie: string;

  const http = () => request(app.getHttpServer());
  const get = (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie);
  const post = (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const patch = (url: string, body: object) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const notice = (key: string) =>
    ds.query(`INSERT INTO "${SCHEMA}".notifications (user_id, event_key, title, body) VALUES ($1, $2, 'T', 'B') RETURNING id`, [adminId, key]);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Notif Apps Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    adminId = (await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`))[0].user_id;
    const login = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    cookie = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('N-01 every notice type the API sends is in the catalog with a recipient', async () => {
    const keys = [...eventKeysInSource(path.join(__dirname, '..', '..', 'src'))];
    expect(keys.length).toBeGreaterThan(5);
    const rows = await ds.query(`SELECT event_key, default_recipient FROM public.notification_event_types WHERE event_key = ANY($1)`, [keys]);
    const known = new Map(rows.map((r: { event_key: string; default_recipient: string }) => [r.event_key, r.default_recipient]));
    expect(keys.filter((k) => !known.get(k))).toEqual([]);
  });

  it('N-04 every notice type the API sends is listed on the admin settings page (LF15), and nothing extra', () => {
    const keys = [...eventKeysInSource(path.join(__dirname, '..', '..', 'src'))].sort();
    expect(Object.keys(SENT_NOTICES).sort()).toEqual(keys);
  });

  it('N-02 the learner bell shows only learner notices and the admin bell only admin notices, each with its own unread count', async () => {
    await ds.query(`DELETE FROM "${SCHEMA}".notifications WHERE user_id = $1`, [adminId]);
    await notice('course_completed');
    await notice('report_export_ready');
    const learner = (await get('/api/v1/learner/notifications').expect(200)).body;
    const admin = (await get('/api/v1/admin/notifications').expect(200)).body;
    const keysOf = (b: { data?: { event_key: string }[]; items?: { event_key: string }[] }) => (b.data ?? b.items ?? []).map((x) => x.event_key);
    expect(keysOf(learner)).toEqual(['course_completed']);
    expect(learner.unread_count).toBe(1);
    expect(keysOf(admin)).toEqual(['report_export_ready']);
    expect(admin.unread_count).toBe(1);
    // "Mark all read" in one app leaves the other app's notices unread.
    await post('/api/v1/learner/notifications/mark-all-read').expect(200);
    expect((await get('/api/v1/admin/notifications').expect(200)).body.unread_count).toBe(1);
  });

  it('N-03 "Course assigned" and "Course completed" open real learner pages', async () => {
    const [c] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status) VALUES ('Links', 'links', 'Short', $1, $1, 'published') RETURNING id`,
      [adminId],
    );
    const [mod] = await ds.query(`INSERT INTO "${SCHEMA}".modules (course_id, title, sort_order) VALUES ($1, 'M1', 0) RETURNING id`, [c.id]);
    const [les] = await ds.query(
      `INSERT INTO "${SCHEMA}".lessons (course_id, module_id, title, content_type, sort_order, is_required) VALUES ($1, $2, 'Read me', 'text', 0, true) RETURNING id`,
      [c.id, mod.id],
    );
    await ds.query(`INSERT INTO "${SCHEMA}".lesson_text (lesson_id, content_html) VALUES ($1, '<p>Hi</p>')`, [les.id]);
    const assigned = await post('/api/v1/admin/enrolments', { course_id: c.id, targets: { user_ids: [adminId] } });
    expect(assigned.status).toBeLessThan(300);
    const [e] = await ds.query(`SELECT id FROM "${SCHEMA}".enrolments WHERE user_id = $1 AND course_id = $2`, [adminId, c.id]);
    const linkOf = async (key: string) =>
      (await ds.query(`SELECT action_url FROM "${SCHEMA}".notifications WHERE user_id = $1 AND event_key = $2 ORDER BY created_at DESC LIMIT 1`, [adminId, key]))[0]?.action_url;
    expect(await linkOf('enrolment_created')).toBe(`/courses/${e.id}`);

    await patch(`/api/v1/learner/courses/${e.id}/lessons/${les.id}/position`, { scrolled_to_bottom: true }).expect(200);
    await ds.query(`UPDATE "${SCHEMA}".lesson_progress SET first_accessed_at = now() - interval '1 hour' WHERE lesson_id = $1`, [les.id]); // OP182: real time to read it
    await post(`/api/v1/learner/courses/${e.id}/lessons/${les.id}/complete`).expect(200);
    expect(await linkOf('course_completed')).toBe(`/courses/${e.id}/complete`);
  });
});
