// test/e2e/audience-assign.e2e-spec.ts
//
// SW61 (user 2026-12-29): a tick on a designation in the Audience of a course gives the course to
// everybody with that designation, without choosing people. The gender ticks narrow it. Taking the
// tick off takes the course back from everybody it was given to (SW67), also from those who started it. People who get or lose a
// designation later follow by themselves.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailService } from '../../src/common/services/mail.service';
import { importPlaces, PlaceRow } from '../../src/database/places-import';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { AudienceSyncService } from '../../src/modules/enrolments/audience-sync.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Ticked designations give the course (SW61)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'audience61';
  const S = `"tenant_${SUB}"`;
  const PW = 'Known@12345';
  const [SANYOJAK, SAHSANYOJAK, NIRDESHAK] = [5, 33, 6];
  const place = (id: number, type: PlaceRow['type'], parent_id: number | null, lft: number, rgt: number, name: string): PlaceRow => ({
    id, type, kind: type, name, name_g: null, wing: 'male', parent_id, lft, rgt, is_pr_mandal: false, reg_no: null, print_order: null,
  });
  const PLACES = [place(1, 'department', null, 1, 8, 'Dept'), place(2, 'region', 1, 2, 7, 'Region'), place(3, 'zone', 2, 3, 4, 'Zone A'), place(4, 'zone', 2, 5, 6, 'Zone B')];
  const ids: Record<string, string> = {};
  let admin = '';

  const call = (method: 'get' | 'post' | 'patch' | 'delete', url: string, body?: object, cookie = admin) =>
    request(app.getHttpServer())[method](`/api/v1${url}`).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const signIn = async (email: string) =>
    cookiesFrom((await request(app.getHttpServer()).post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password: PW }).expect(200)).headers['set-cookie'] as unknown as string[]);

  const makeCourse = async (title: string, status = 'published'): Promise<string> => {
    const id = (await call('post', '/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body.id;
    // Both genders ticked, as an admin does for everyone; SW64: with none ticked nobody gets the course (AUD-15).
    await ds.query(`UPDATE ${S}.courses SET audience_genders = '{male,female}' WHERE id = $1`, [id]);
    if (status !== 'draft') await ds.query(`UPDATE ${S}.courses SET status = $2, published_at = now() WHERE id = $1`, [id, status]);
    return id;
  };
  const tick = async (course: string, designations: number[], genders?: string[]) =>
    (await call('patch', `/admin/courses/${course}`, { audience_designation_ids: designations, ...(genders ? { audience_genders: genders } : {}) }).expect(200)).body;
  /** Who has the course, by key, with the status. */
  const who = async (course: string): Promise<string[]> => {
    const rows: Array<{ user_id: string; status: string }> = await ds.query(`SELECT user_id, status FROM ${S}.enrolments WHERE course_id = $1`, [course]);
    return rows.map((r) => `${Object.keys(ids).find((k) => ids[k] === r.user_id)}:${r.status}`).sort();
  };
  const addPerson = async (key: string, designations: Array<[number, number]>, gender: 'male' | 'female') => {
    ids[key] = (await call('post', '/users', { email: `${key}@aud61.test`, name: `P ${key}`, roles: ['learner'], employeeId: `no-${key}`, gender, password: PW, mustChangePassword: false }).expect(201)).body.id;
    for (const [designationId, placeId] of designations) await call('post', `/users/${ids[key]}/designations`, { designationId, placeIds: [placeId] }).expect(200);
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async () => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Audience 61', kind: 'paid', authMode: 'both',
      firstAdminEmail: 'admin@aud61.test', firstAdminName: 'Asha Admin', firstAdminPasswordHash: await bcrypt.hash(PW, 10),
    });
    await ds.transaction(async (m) => {
      await m.query(`SET LOCAL search_path TO "tenant_${SUB}", public`);
      await importPlaces(m, PLACES);
    });
    admin = await signIn('admin@aud61.test');
    await addPerson('san', [[SANYOJAK, 3]], 'male');
    await addPerson('sah1', [[SAHSANYOJAK, 3]], 'male');
    await addPerson('sah2', [[SAHSANYOJAK, 4], [NIRDESHAK, 3]], 'female');
    await addPerson('nird', [[NIRDESHAK, 3]], 'male');
    await addPerson('none', [], 'male');
    await addPerson('off', [[SAHSANYOJAK, 3]], 'male');
    await call('post', `/users/${ids.off}/deactivate`).expect((r) => { if (r.status >= 300) throw new Error(`deactivate ${r.status}`); });
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('AUD-01 SW61: a tick gives the course to everybody with the designation, once each, and to nobody else', async () => {
    const c = await makeCourse('AUD01');
    const body = await tick(c, [SAHSANYOJAK, NIRDESHAK]);
    expect(body.audience_change).toEqual({ added: 3, removed: 0 });
    expect(await who(c)).toEqual(['nird:active', 'sah1:active', 'sah2:active']);
    expect((await tick(c, [SAHSANYOJAK, NIRDESHAK])).audience_change).toEqual({ added: 0, removed: 0 });
    const list = (await call('get', `/admin/courses/${c}/enrolments`).expect(200)).body;
    expect(list.data.map((r: { source_type: string }) => r.source_type)).toEqual(['audience', 'audience', 'audience']);
    expect((await call('get', `/admin/courses/${c}`).expect(200)).body.enrolment_count).toBe(3);
  });

  it('AUD-02 SW61: the learner sees the course and gets a notice; the person above sees it in My Team', async () => {
    const c = await makeCourse('AUD02');
    await tick(c, [SAHSANYOJAK]);
    const learner = await signIn('sah1@aud61.test');
    expect(JSON.stringify((await call('get', '/learner/my-courses', undefined, learner).expect(200)).body)).toContain('AUD02');
    const [n] = await ds.query(`SELECT count(*)::int AS n FROM ${S}.notifications WHERE user_id = $1 AND metadata->>'course_id' = $2`, [ids.sah1, c]);
    expect(n.n).toBe(1);
    const above = await signIn('san@aud61.test');
    const course = (await call('get', '/learner/team/courses', undefined, above).expect(200)).body.items.find((x: { title: string }) => x.title === 'AUD02');
    expect(course).toMatchObject({ people: 2, notStarted: 2 }); // sah2 too: also Nirdeshak in the zone of san
  });

  it('AUD-03 SW61: the gender ticks narrow it, both ways', async () => {
    const c = await makeCourse('AUD03');
    await tick(c, [SAHSANYOJAK], ['female']);
    expect(await who(c)).toEqual(['sah2:active']);
    expect((await tick(c, [SAHSANYOJAK], ['male'])).audience_change).toEqual({ added: 1, removed: 1 });
    expect(await who(c)).toEqual(['sah1:active']);
    await tick(c, [SAHSANYOJAK], ['male', 'female']);
    expect(await who(c)).toEqual(['sah1:active', 'sah2:active']);
  });

  it('AUD-04 SW61: no tick gives the course to nobody, also with a gender ticked', async () => {
    const c = await makeCourse('AUD04');
    await tick(c, [], ['male']);
    expect(await who(c)).toEqual([]);
  });

  it('AUD-05 SW61: taking the tick off takes the course back, with the unread notice; ticking again gives it back', async () => {
    const c = await makeCourse('AUD05');
    await tick(c, [SAHSANYOJAK]);
    await ds.query(`UPDATE ${S}.enrolments SET started_at = now(), progress_percent = 25 WHERE course_id = $1 AND user_id = $2`, [c, ids.sah1]);
    expect((await tick(c, [])).audience_change).toEqual({ added: 0, removed: 2 }); // SW67: also from sah1, who started it
    expect(await who(c)).toEqual(['sah1:cancelled']);
    const [n] = await ds.query(`SELECT count(*)::int AS n FROM ${S}.notifications WHERE user_id = $1 AND metadata->>'course_id' = $2`, [ids.sah2, c]);
    expect(n.n).toBe(0);
    await tick(c, [SAHSANYOJAK]); // a wrong untick is put right by ticking again
    expect(await who(c)).toEqual(['sah1:active', 'sah2:active']);
  });

  it('AUD-06 SW61: a course given by hand, finished or cancelled is left as it is', async () => {
    const c = await makeCourse('AUD06');
    await call('post', '/admin/enrolments', { course_id: c, targets: { user_ids: [ids.sah1, ids.sah2, ids.nird] } }).expect((r) => { if (r.status >= 300) throw new Error(JSON.stringify(r.body)); });
    await ds.query(`UPDATE ${S}.enrolments SET status = 'completed', completed_at = now() WHERE course_id = $1 AND user_id = $2`, [c, ids.sah2]);
    await ds.query(`UPDATE ${S}.enrolments SET status = 'cancelled', cancelled_at = now() WHERE course_id = $1 AND user_id = $2`, [c, ids.nird]);
    const before = await who(c);
    expect((await tick(c, [SAHSANYOJAK, NIRDESHAK])).audience_change).toEqual({ added: 0, removed: 0 });
    expect((await tick(c, [])).audience_change).toEqual({ added: 0, removed: 0 });
    expect(await who(c)).toEqual(before);
  });

  it('AUD-07 SW61: ticks on a draft wait; publishing gives the course; an archived course is not given', async () => {
    const c = await makeCourse('AUD07', 'draft');
    expect((await tick(c, [SANYOJAK])).audience_change).toEqual({ added: 0, removed: 0 });
    expect(await who(c)).toEqual([]);
    await ds.query(`UPDATE ${S}.courses SET status = 'archived', published_at = now(), archived_at = now() WHERE id = $1`, [c]);
    await app.get(AudienceSyncService).syncTenant(`tenant_${SUB}`);
    expect(await who(c)).toEqual([]);
    await call('post', `/admin/courses/${c}/unarchive`).expect((r) => { if (r.status >= 300) throw new Error(JSON.stringify(r.body)); });
    expect(await who(c)).toEqual(['san:active']);
  });

  it('AUD-08 SW61: a person who gets the designation later gets the course; who loses it before opening loses the course', async () => {
    const c = await makeCourse('AUD08');
    await tick(c, [SANYOJAK]);
    await call('post', `/users/${ids.none}/designations`, { designationId: SANYOJAK, placeIds: [3, 4] }).expect(200);
    expect(await who(c)).toEqual(['none:active', 'san:active']);
    await call('delete', `/users/${ids.none}/designations/3/${SANYOJAK}`).expect(200);
    expect(await who(c)).toEqual(['none:active', 'san:active']); // still Sanyojak of the other place
    await call('delete', `/users/${ids.none}/designations/4/${SANYOJAK}`).expect(200);
    expect(await who(c)).toEqual(['san:active']);
  });

  it('AUD-09 SW61: the hourly run brings in people who changed another way, and a second run changes nothing', async () => {
    const c = await makeCourse('AUD09');
    await tick(c, [NIRDESHAK]);
    await ds.query(`INSERT INTO ${S}.user_places (user_id, place_id, designation_id) VALUES ($1, 4, $2)`, [ids.none, NIRDESHAK]);
    await app.get(AudienceSyncService).syncTenant(`tenant_${SUB}`);
    expect(await who(c)).toEqual(['nird:active', 'none:active', 'sah2:active']);
    expect(await app.get(AudienceSyncService).syncTenant(`tenant_${SUB}`)).toEqual({ added: 0, removed: 0 });
  });

  it('AUD-10 SW61: the course default due date is used, and the audit log says how many got it', async () => {
    const c = await makeCourse('AUD10');
    await ds.query(`UPDATE ${S}.courses SET default_due_date_offset_days = 10 WHERE id = $1`, [c]);
    await tick(c, [SANYOJAK]);
    const [e] = await ds.query(`SELECT due_date FROM ${S}.enrolments WHERE course_id = $1 AND user_id = $2`, [c, ids.san]);
    expect(Math.round((new Date(e.due_date).getTime() - Date.now()) / 86_400_000)).toBe(10);
    const [log] = await ds.query(`SELECT details FROM ${S}.audit_logs WHERE entity_id = $1 AND action = 'enrolment.audience_changed'`, [c]);
    expect(log.details).toMatchObject({ enrolled: 1, taken_back: 0 });
  });

  it('AUD-11 SW61: a changed gender and a reactivated person follow the ticks at once', async () => {
    const c = await makeCourse('AUD11');
    await tick(c, [SAHSANYOJAK], ['female']);
    expect(await who(c)).toEqual(['sah2:active']);
    await call('patch', `/users/${ids.sah1}`, { gender: 'female' }).expect(200);
    expect(await who(c)).toEqual(['sah1:active', 'sah2:active']);
    await call('patch', `/users/${ids.sah1}`, { gender: 'male' }).expect(200);
    expect(await who(c)).toEqual(['sah2:active']);
    await tick(c, [SAHSANYOJAK], ['male', 'female']);
    expect(await who(c)).toEqual(['sah1:active', 'sah2:active']);
    await call('post', `/users/${ids.off}/reactivate`).expect((r) => { if (r.status >= 300) throw new Error(JSON.stringify(r.body)); });
    expect(await who(c)).toEqual(['off:active', 'sah1:active', 'sah2:active']);
  });

  it('AUD-16 SW67: an untick hides the course also from who started or finished it; a tick brings it back with the progress', async () => {
    const c = await makeCourse('AUD16');
    await tick(c, [SAHSANYOJAK]);
    const row = async (key: string) => (await ds.query(`SELECT id, status, progress_percent::float AS percent, completed_at, cancelled_by FROM ${S}.enrolments WHERE course_id = $1 AND user_id = $2`, [c, ids[key]]))[0];
    await ds.query(`UPDATE ${S}.enrolments SET started_at = now(), last_accessed_at = now(), progress_percent = 25 WHERE course_id = $1 AND user_id = $2`, [c, ids.sah1]);
    await ds.query(`UPDATE ${S}.enrolments SET started_at = now(), last_accessed_at = now(), progress_percent = 100, status = 'completed', completed_at = now() WHERE course_id = $1 AND user_id = $2`, [c, ids.sah2]);
    const [started, finished] = [await row('sah1'), await row('sah2')];
    const learner = await signIn('sah1@aud61.test');
    const above = await signIn('san@aud61.test');
    const seen = async (query = '') => JSON.stringify((await call('get', `/learner/my-courses${query}`, undefined, learner).expect(200)).body).includes('AUD16');
    const inTeam = async () => JSON.stringify((await call('get', '/learner/team/courses', undefined, above).expect(200)).body).includes('AUD16');
    expect([await seen(), await inTeam()]).toEqual([true, true]);
    await call('get', `/learner/courses/${started.id}`, undefined, learner).expect(200);

    await tick(c, []);
    expect([(await row('sah1')).status, (await row('sah2')).status]).toEqual(['cancelled', 'cancelled']);
    expect([await seen(), await seen('?status=cancelled'), await inTeam()]).toEqual([false, false, false]);
    await call('get', `/learner/courses/${started.id}`, undefined, learner).expect(404); // an old link
    expect(await app.get(AudienceSyncService).syncTenant(`tenant_${SUB}`)).toEqual({ added: 0, removed: 0 });

    await tick(c, [SAHSANYOJAK]);
    expect(await row('sah1')).toMatchObject({ id: started.id, status: 'active', percent: 25 });
    expect(await row('sah2')).toMatchObject({ id: finished.id, status: 'completed', percent: 100, completed_at: finished.completed_at });
    expect([await seen(), await inTeam()]).toEqual([true, true]);
    await call('get', `/learner/courses/${started.id}`, undefined, learner).expect(200);
  });

  it('AUD-17 SW67: a course an admin cancelled for one person does not come back with the tick', async () => {
    const c = await makeCourse('AUD17');
    await tick(c, [SAHSANYOJAK]);
    const [e] = await ds.query(`SELECT id FROM ${S}.enrolments WHERE course_id = $1 AND user_id = $2`, [c, ids.sah1]);
    await call('post', `/admin/enrolments/${e.id}/cancel`, {}).expect((r) => { if (r.status >= 300) throw new Error(JSON.stringify(r.body)); });
    await tick(c, []);
    await tick(c, [SAHSANYOJAK]);
    expect((await who(c)).filter((x) => x.startsWith('sah1'))).toEqual(['sah1:cancelled']);
  });

  it('AUD-18 SW69: the notices of a taken back course are hidden and not counted, and show again when it is given again', async () => {
    const c = await makeCourse('AUD18');
    await tick(c, [SAHSANYOJAK]);
    const [e] = await ds.query(`SELECT id FROM ${S}.enrolments WHERE course_id = $1 AND user_id = $2`, [c, ids.sah1]);
    await ds.query(`UPDATE ${S}.enrolments SET started_at = now(), last_accessed_at = now(), progress_percent = 100, status = 'completed', completed_at = now() WHERE id = $1`, [e.id]);
    await ds.query(`UPDATE ${S}.notifications SET is_read = true, read_at = now() WHERE user_id = $1`, [ids.sah1]);
    // As the app writes them: "completed" names the enrolment, "quiz passed" only links to it.
    const add = (key: string, url: string | null, meta: object) =>
      ds.query(`INSERT INTO ${S}.notifications (user_id, event_key, title, body, action_url, metadata) VALUES ($1, $2::varchar, 'AUD18 ' || $2::varchar, 'x', $3, $4)`, [ids.sah1, key, url, JSON.stringify(meta)]);
    await add('course_completed', null, { course_id: c, enrolment_id: e.id });
    await add('quiz_passed', `/courses/${e.id}/lessons/${e.id}/quiz`, { score_percent: 100 });
    await add('enrolment_reminder', null, {}); // of no course: always there
    const learner = await signIn('sah1@aud61.test');
    const bell = async () => {
      const b = (await call('get', '/learner/notifications?page_size=100', undefined, learner).expect(200)).body;
      return { mine: b.data.filter((n: { title: string }) => n.title.startsWith('AUD18')).map((n: { event_key: string }) => n.event_key).sort(), unread: b.unread_count, assigned: b.data.some((n: { body: string }) => n.body.includes('AUD18')) };
    };
    expect(await bell()).toEqual({ mine: ['course_completed', 'enrolment_reminder', 'quiz_passed'], unread: 3, assigned: true });
    await tick(c, []);
    expect(await bell()).toEqual({ mine: ['enrolment_reminder'], unread: 1, assigned: false });
    // "Mark all read" does not touch what the learner cannot see.
    await call('post', '/learner/notifications/mark-all-read', {}, learner).expect(200);
    await tick(c, [SAHSANYOJAK]);
    const back = await bell();
    expect(back.mine).toEqual(['course_completed', 'enrolment_reminder', 'quiz_passed']);
    expect(back.unread).toBe(3); // the two hidden ones, and the new "New course assigned"
  });

  it('AUD-19 SW69: my-courses with started=true leaves out a course that was never opened', async () => {
    const c = await makeCourse('AUD19');
    await tick(c, [SAHSANYOJAK]);
    const learner = await signIn('sah1@aud61.test');
    const has = async (query: string) => (await call('get', `/learner/my-courses?page_size=100${query}`, undefined, learner).expect(200)).body.data.some((x: { course: { title: string } }) => x.course.title === 'AUD19');
    expect([await has(''), await has('&status=active'), await has('&status=active&started=true')]).toEqual([true, true, false]);
    await ds.query(`UPDATE ${S}.enrolments SET started_at = now() WHERE course_id = $1 AND user_id = $2`, [c, ids.sah1]);
    expect(await has('&status=active&started=true')).toBe(true);
  });

  const history = async (course: string) => (await call('get', `/admin/courses/${course}/audience-history`).expect(200)).body.items;

  it('AUD-12 SW62: the history says who ticked what and when, and who got the course; the untick stays in it too', async () => {
    const c = await makeCourse('AUD12');
    expect(await history(c)).toEqual([]);
    await tick(c, [SAHSANYOJAK]);
    await tick(c, []);
    const [off, on, ...rest] = await history(c);
    expect(rest).toEqual([]);
    expect(on).toMatchObject({ by: 'Asha Admin', ticked: 'SahSanyojak', unticked: null, given: 3, taken_back: 0, taken_back_from: null });
    expect(on.given_to).toContain('P sah1');
    expect(off).toMatchObject({ by: 'Asha Admin', ticked: null, unticked: 'SahSanyojak', given: 0, given_to: null, taken_back: 3 });
    expect(off.taken_back_from).toContain('P sah1');
    expect(Date.now() - new Date(off.at).getTime()).toBeLessThan(60_000);
  });

  it('AUD-13 SW62: a tick that gives nobody the course is in the history (draft, gender); a save without a change is not', async () => {
    const c = await makeCourse('AUD13', 'draft');
    await tick(c, [SANYOJAK, NIRDESHAK]);
    await tick(c, [SANYOJAK, NIRDESHAK]);
    await tick(c, [NIRDESHAK], ['male']);
    await call('patch', `/admin/courses/${c}`, { estimated_duration_minutes: 5 }).expect(200);
    const items = await history(c);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ ticked: null, unticked: 'Female, Sanyojak', given: 0, taken_back: 0 });
    expect(items[1]).toMatchObject({ ticked: 'Sanyojak, Nirdeshak', unticked: null, given: 0 });
  });

  it('AUD-14 SW62: a learner cannot read the history', async () => {
    const c = await makeCourse('AUD14');
    await call('get', `/admin/courses/${c}/audience-history`, undefined, await signIn('sah1@aud61.test')).expect(403);
  });

  it('AUD-15 SW64: without a gender tick nobody gets the course; a gender tick gives it; taking both off takes it back', async () => {
    const c = await makeCourse('AUD15');
    expect((await tick(c, [SAHSANYOJAK], [])).audience_change).toEqual({ added: 0, removed: 0 });
    await app.get(AudienceSyncService).syncTenant(`tenant_${SUB}`);
    expect(await who(c)).toEqual([]);
    const both = (await tick(c, [SAHSANYOJAK], ['male', 'female'])).audience_change;
    expect(both.added).toBeGreaterThan(0);
    expect((await tick(c, [SAHSANYOJAK], [])).audience_change).toEqual({ added: 0, removed: both.added });
    expect(await who(c)).toEqual([]);
  });
});
