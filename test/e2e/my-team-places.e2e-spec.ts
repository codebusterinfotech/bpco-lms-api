// test/e2e/my-team-places.e2e-spec.ts
//
// SW52 (user 2026-12-29): "My team" in the learner app. A person sees the people below: those with a
// lower designation in the same place or in a place inside it, with their course progress. The
// designations by place are SW48's; the places and people here are made up.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailService } from '../../src/common/services/mail.service';
import { importPlaces, PlaceRow } from '../../src/database/places-import';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const place = (id: number, type: PlaceRow['type'], parent_id: number | null, lft: number, rgt: number, name: string): PlaceRow => ({
  id, type, kind: type, name, name_g: null, wing: 'male', parent_id, lft, rgt, is_pr_mandal: false, reg_no: null, print_order: null,
});
const LIST: PlaceRow[] = [
  place(2, 'department', null, 1, 20, 'Dept'),
  place(20, 'region', 2, 2, 19, 'Region'),
  place(30, 'zone', 20, 3, 12, 'Zone A'),
  place(40, 'xetra', 30, 4, 9, 'Xetra A1'),
  place(50, 'mandal', 40, 5, 6, 'Alpha'),
  place(51, 'mandal', 40, 7, 8, 'Beta'),
  place(41, 'xetra', 30, 10, 11, 'Xetra A2'),
  place(31, 'zone', 20, 13, 18, 'Zone B'),
  place(42, 'xetra', 31, 14, 17, 'Zone A'), // SW58: a xetra of Zone B with the name of the other zone
  place(52, 'mandal', 42, 15, 16, 'Gamma'),
];
// Of the company's list (SW20), highest first: 2.2, 7, 8, 11, 22.
const DEPT_ADMIN = 2, SANYOJAK = 5, NIRDESHAK = 6, SANCHALAK = 9, SAHSANCHALAK = 15;

describe('SW52 my team: the people below, by place and designation', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'teamco';
  const HOST = hostFor(SUB);
  const PASSWORD = 'Learner@12345';
  const ADMIN = { email: 'admin@teamco.test', password: 'Admin@12345' };
  const ids: Record<string, string> = {};
  let admin = '';
  const course: string[] = [];

  const signIn = async (who: { email: string; password: string }) =>
    cookiesFrom((await request(app.getHttpServer()).post('/api/v1/auth/login').set('Host', HOST).send(who).expect(200)).headers['set-cookie'] as unknown as string[]);
  const call = (method: 'get' | 'post', url: string, body: object | undefined, as: string) => {
    const r = request(app.getHttpServer())[method](`/api/v1${url}`).set('Host', HOST).set('Cookie', as);
    return body ? r.send(body) : r;
  };
  const cookies: Record<string, string> = {};
  const team = async (key: string, query = '') => {
    cookies[key] ??= await signIn({ email: `${key}@teamco.test`, password: PASSWORD });
    return (await call('get', `/learner/team?${query}`, undefined, cookies[key]).expect(200)).body;
  };
  const names = (b: { items: Array<{ name: string }> }) => b.items.map((i) => i.name);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async () => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Team Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Asha Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    await ds.transaction(async (m) => {
      await m.query(`SET LOCAL search_path TO "tenant_${SUB}", public`);
      await importPlaces(m, LIST);
    });
    admin = await signIn(ADMIN);
    const people: Array<[string, Array<[number, number]>]> = [
      ['depadmin', [[DEPT_ADMIN, 30]]],
      ['sanyojak', [[SANYOJAK, 30]]],
      ['nird1', [[NIRDESHAK, 40]]],
      ['nird2', [[NIRDESHAK, 41]]],
      ['sanch', [[SANCHALAK, 50], [SANCHALAK, 51]]],
      ['sahsanch', [[SAHSANCHALAK, 50]]],
      ['nirdb', [[NIRDESHAK, 42]]],
      ['other', [[SANCHALAK, 52]]],
      ['mixed', [[SANCHALAK, 52], [SAHSANCHALAK, 51]]],
      ['nobody', []],
    ];
    for (const [key, posts] of people) {
      ids[key] = (await call('post', '/users', { email: `${key}@teamco.test`, name: `P ${key}`, roles: ['learner'], employeeId: `no-${key}`, password: PASSWORD, mustChangePassword: false }, admin).expect(201)).body.id;
      for (const [designationId, placeId] of posts) await call('post', `/users/${ids[key]}/designations`, { designationId, placeIds: [placeId] }, admin).expect(200);
    }
    // Four courses. "sanch": one finished, one running and late, one cancelled, one done again after an old one.
    const [a] = await ds.query(`SELECT id FROM "tenant_${SUB}".users WHERE name = 'Asha Admin'`);
    for (const n of [1, 2, 3, 4]) course.push((await call('post', '/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Course ${n}`, short_description: 'x' }, admin).expect(201)).body.id);
    const enrol = (c: number, status: string, more: { overdue?: boolean; daysAgo?: number } = {}) =>
      ds.query(
        `INSERT INTO "tenant_${SUB}".enrolments (course_id, user_id, source_type, enrolled_by, status, is_overdue, enrolled_at)
         VALUES ($1, $2, 'individual', $3, $4, $5, now() - make_interval(days => $6))`,
        [course[c - 1], ids.sanch, a.id, status, more.overdue ?? false, more.daysAgo ?? 0],
      );
    await enrol(1, 'completed');
    await enrol(2, 'active', { overdue: true });
    await enrol(3, 'cancelled');
    await enrol(4, 'expired', { daysAgo: 9 });
    await enrol(4, 'completed');
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('TM-01 SW52: a Department Admin of a zone sees everyone below in that zone, the highest first, and nobody of another zone', async () => {
    const b = await team('depadmin');
    expect(names(b)).toEqual(['P sanyojak', 'P nird1', 'P nird2', 'P sanch', 'P mixed', 'P sahsanch']);
    expect(b).toMatchObject({ page: 1, totalItems: 6, total: 6 });
    expect(b.mine).toEqual([{ designation: expect.objectContaining({ id: DEPT_ADMIN, name: 'Department Admin' }), place: expect.objectContaining({ id: 30, name: 'Zone A' }) }]);
  });

  it('TM-02 SW52: the same designation and a higher one are not below, also in the same place', async () => {
    expect(names(await team('sanyojak'))).toEqual(['P nird1', 'P nird2', 'P sanch', 'P mixed', 'P sahsanch']);
    expect(names(await team('nird1'))).toEqual(['P sanch', 'P mixed', 'P sahsanch']);
    expect(names(await team('nird2'))).toEqual([]);
    expect(names(await team('sanch'))).toEqual(['P mixed', 'P sahsanch']);
    expect(names(await team('sahsanch'))).toEqual([]);
  });

  it('TM-03 SW52: of a person only the designations inside my part are shown', async () => {
    const mixed = (await team('depadmin', 'q=no-mixed')).items[0];
    expect(mixed.posts.map((p: { designation: { id: number }; place: { id: number } }) => [p.designation.id, p.place.id])).toEqual([[SAHSANCHALAK, 51]]);
    const sanch = (await team('depadmin', 'q=no-sanch')).items[0];
    expect(sanch.posts.map((p: { place: { name: string } }) => p.place.name)).toEqual(['Alpha', 'Beta']);
  });

  it('TM-04 SW52: the courses of each person are counted: the newest enrolment of a course, without cancelled ones', async () => {
    const [sanch] = (await team('depadmin', 'q=no-sanch')).items;
    expect(sanch).toMatchObject({ name: 'P sanch', employeeId: 'no-sanch', courses: { assigned: 3, completed: 2, overdue: 1 } });
    const [nird] = (await team('depadmin', 'q=no-nird1')).items;
    expect(nird.courses).toEqual({ assigned: 0, completed: 0, inProgress: 0, notStarted: 0, ended: 0, overdue: 0 });
  });

  it('TM-05 SW52: counts for each designation, a filter, a search by name, number or place, and pages', async () => {
    const b = await team('depadmin');
    expect(b.designations.map((d: { id: number; count: number }) => [d.id, d.count])).toEqual([[SANYOJAK, 1], [NIRDESHAK, 2], [SANCHALAK, 1], [SAHSANCHALAK, 2]]);
    const some = await team('depadmin', `designationId=${NIRDESHAK}`);
    expect(names(some)).toEqual(['P nird1', 'P nird2']);
    expect(some).toMatchObject({ totalItems: 2, total: 6 });
    expect(some.designations).toHaveLength(4);
    expect(names(await team('depadmin', 'q=beta'))).toEqual(['P sanch', 'P mixed']);
    expect(names(await team('depadmin', `q=${encodeURIComponent('%')}`))).toEqual([]);
    const second = await team('depadmin', 'pageSize=4&page=2');
    expect(names(second)).toEqual(['P mixed', 'P sahsanch']);
    await call('get', '/learner/team?pageSize=1000', undefined, cookies.depadmin).expect(400);
  });

  it('TM-06 SW52: without a designation the list is empty; no email or mobile is given; it needs a sign-in', async () => {
    expect(await team('nobody')).toMatchObject({ mine: [], designations: [], items: [], total: 0 });
    expect(Object.keys((await team('depadmin')).items[0]).sort()).toEqual(['courses', 'employeeId', 'id', 'name', 'posts']);
    await request(app.getHttpServer()).get('/api/v1/learner/team').set('Host', HOST).expect(401);
  });

  // --- SW58: which course, how far, and who has opened it ---
  const get = async (key: string, url: string, status = 200) => {
    cookies[key] ??= await signIn({ email: `${key}@teamco.test`, password: PASSWORD });
    return (await call('get', url, undefined, cookies[key]).expect(status)).body;
  };

  it('TM-08 SW58: a person above sees the courses of the people below, with how many finished, are busy or never opened it', async () => {
    const [a] = await ds.query(`SELECT id FROM "tenant_${SUB}".users WHERE name = 'Asha Admin'`);
    const enrol = (who: string, status: string, percent: number, started: boolean) =>
      ds.query(
        `INSERT INTO "tenant_${SUB}".enrolments (course_id, user_id, source_type, enrolled_by, status, progress_percent, started_at, last_accessed_at)
         VALUES ($1, $2, 'individual', $3, $4, $5, CASE WHEN $6 THEN now() END, CASE WHEN $6 THEN now() END)`,
        [course[0], ids[who], a.id, status, percent, started],
      );
    await enrol('nird1', 'active', 40.6, true);
    await enrol('sahsanch', 'active', 0, false);
    await enrol('other', 'active', 0, false); // another zone
    const { items } = await get('depadmin', '/learner/team/courses');
    expect(items.map((c: { title: string }) => c.title)).toEqual(['Course 1', 'Course 2', 'Course 4']);
    expect(items[0]).toEqual({ id: course[0], title: 'Course 1', people: 3, completed: 1, inProgress: 1, notStarted: 1, ended: 0, late: 0, averagePercent: 46, tickedFor: [] });
    expect(items[1]).toMatchObject({ people: 1, completed: 0, late: 1 });
    expect((await get('sanch', '/learner/team/courses')).items).toEqual([expect.objectContaining({ title: 'Course 1', people: 1, notStarted: 1 })]);
    expect((await get('nobody', '/learner/team/courses')).items).toEqual([]);
  });

  it('TM-09 SW58: for one course the list has only the people with it, each with the progress; a state filters it', async () => {
    const b = await team('depadmin', `courseId=${course[0]}`);
    expect(names(b)).toEqual(['P nird1', 'P sanch', 'P sahsanch']);
    expect(b).toMatchObject({ total: 3, totalItems: 3 });
    expect(b.designations.map((d: { id: number; count: number }) => [d.id, d.count])).toEqual([[NIRDESHAK, 1], [SANCHALAK, 1], [SAHSANCHALAK, 1]]);
    expect(b.items[0].course).toMatchObject({ state: 'in_progress', percent: 40, late: false, completedAt: null, startedAt: expect.any(String), lastSeenAt: expect.any(String) });
    expect(b.items[1].course).toMatchObject({ state: 'completed', percent: 100 });
    expect(b.items[2].course).toMatchObject({ state: 'not_started', percent: 0, startedAt: null, lastSeenAt: null });
    expect(names(await team('depadmin', `courseId=${course[0]}&state=not_started`))).toEqual(['P sahsanch']);
    expect(names(await team('depadmin', `courseId=${course[1]}&state=late`))).toEqual(['P sanch']);
    expect(names(await team('depadmin', `courseId=${course[2]}`))).toEqual([]);
    await call('get', '/learner/team?courseId=x', undefined, cookies.depadmin).expect(400);
    await call('get', '/learner/team?state=x', undefined, cookies.depadmin).expect(400);
  });

  it('TM-10 SW58: the courses of one person below; anybody else is not found', async () => {
    const { items } = await get('depadmin', `/learner/team/${ids.sanch}/courses`);
    expect(items.map((c: { title: string; state: string; late: boolean }) => [c.title, c.state, c.late])).toEqual([
      ['Course 1', 'completed', false], ['Course 2', 'not_started', true], ['Course 4', 'completed', false],
    ]);
    await get('depadmin', `/learner/team/${ids.other}/courses`, 404);
    await get('sahsanch', `/learner/team/${ids.sanch}/courses`, 404);
    await get('depadmin', `/learner/team/${ids.depadmin}/courses`, 404);
    await get('depadmin', '/learner/team/x/courses', 400);
    await request(app.getHttpServer()).get('/api/v1/learner/team/courses').set('Host', HOST).expect(401);
  });

  it('TM-11 SW58: the numbers of every course add up, also with ended and late people, and equal the people inside', async () => {
    const [a] = await ds.query(`SELECT id FROM "tenant_${SUB}".users WHERE name = 'Asha Admin'`);
    for (const [who, status, late, started] of [['nird1', 'expired', false, true], ['nird2', 'active', true, true], ['sanyojak', 'active', true, false], ['mixed', 'completed', false, true]] as const)
      await ds.query(
        `INSERT INTO "tenant_${SUB}".enrolments (course_id, user_id, source_type, enrolled_by, status, is_overdue, progress_percent, started_at)
         VALUES ($1, $2, 'individual', $3, $4, $5, 20, CASE WHEN $6 THEN now() END)`,
        [course[2], ids[who], a.id, status, late, started],
      );
    const { items } = await get('depadmin', '/learner/team/courses');
    expect(items.find((c: { title: string }) => c.title === 'Course 3')).toMatchObject({ people: 4, completed: 1, inProgress: 1, notStarted: 1, ended: 1, late: 2 });
    for (const c of items) {
      expect(c.completed + c.inProgress + c.notStarted + c.ended).toBe(c.people);
      const count = async (state: string) => (await team('depadmin', `courseId=${c.id}${state && `&state=${state}`}`)).totalItems;
      expect([await count(''), await count('completed'), await count('in_progress'), await count('not_started'), await count('late')])
        .toEqual([c.people, c.completed, c.inProgress, c.notStarted, c.late]);
    }
  });

  it('TM-19 SW74: "pending" is everybody who has the course and has not completed it, also with ended access', async () => {
    const { items } = await get('depadmin', '/learner/team/courses');
    const pending = (id: string) => team('depadmin', `courseId=${id}&state=pending`);
    for (const c of items) expect((await pending(c.id)).totalItems).toBe(c.people - c.completed);
    const list = (await pending(course[2])).items;
    expect(names({ items: list })).toContain('P nird1'); // the access of nird1 has ended
    expect(list.every((i: { course: { state: string } }) => i.course.state !== 'completed')).toBe(true);
  });

  it('TM-20 SW75: all courses together count each person once, also with two courses or two designations; completed = all own courses', async () => {
    const { items, people } = await get('depadmin', '/learner/team/courses');
    const withCourse = (await team('depadmin')).items.filter((i: { courses: { assigned: number } }) => i.courses.assigned);
    expect(people).toEqual({ all: withCourse.length, completed: withCourse.filter((i: { courses: { assigned: number; completed: number } }) => i.courses.completed === i.courses.assigned).length });
    expect(people.all).toBeLessThan(items.reduce((n: number, c: { people: number }) => n + c.people, 0)); // P sanch has 3 courses
    expect(people.completed).toBeGreaterThan(0);
    expect(people.completed).toBeLessThan(people.all);
    expect((await get('other', '/learner/team/courses')).people).toEqual({ all: 0, completed: 0 });
  });

  // --- SW71: the Report page ---
  const csv = async (key: string, url: string) => {
    cookies[key] ??= await signIn({ email: `${key}@teamco.test`, password: PASSWORD });
    const res = await call('get', url, undefined, cookies[key]).expect(200).expect('Content-Type', /text\/csv/).expect('Content-Disposition', /attachment; filename="[a-z-]+\.csv"/);
    expect(res.text.charCodeAt(0)).toBe(0xfeff); // Excel then reads Gujarati names right
    return res.text.slice(1).trimEnd().split('\r\n');
  };

  it('TM-15 SW71: of each person every state is counted, and the states add up to the courses', async () => {
    const { items } = await team('depadmin');
    const of = (n: string) => items.find((i: { name: string }) => i.name === n).courses;
    expect(of('P sanch')).toEqual({ assigned: 3, completed: 2, inProgress: 0, notStarted: 1, ended: 0, overdue: 1 });
    expect(of('P nird1')).toEqual({ assigned: 2, completed: 0, inProgress: 1, notStarted: 0, ended: 1, overdue: 0 });
    expect(of('P nird2')).toEqual({ assigned: 1, completed: 0, inProgress: 1, notStarted: 0, ended: 0, overdue: 1 });
    for (const { courses: c } of items) expect(c.completed + c.inProgress + c.notStarted + c.ended).toBe(c.assigned);
  });

  it('TM-16 SW71: the course report as a file has one line for each course, with the numbers of the screen', async () => {
    const [head, ...lines] = await csv('depadmin', '/learner/team/report/courses.csv');
    expect(head).toBe('Course,People,Completed,In progress,Not opened,Access ended,Overdue,Average progress %');
    const { items } = await get('depadmin', '/learner/team/courses');
    expect(lines).toEqual(items.map((c: Record<string, unknown>) => [c.title, c.people, c.completed, c.inProgress, c.notStarted, c.ended, c.late, c.averagePercent].join(',')));
    expect(lines).toContain('Course 3,4,1,1,1,1,2,' + items.find((c: { title: string }) => c.title === 'Course 3').averagePercent);
  });

  it('TM-17 SW71: the karyakar report as a file has everybody below and nobody else, in the order and with the numbers of the screen', async () => {
    const [head, ...lines] = await csv('depadmin', '/learner/team/report/people.csv');
    expect(head).toBe('Name,Karyakar number,Designation,Place,Courses,Completed,In progress,Not opened,Access ended,Overdue,Completed %');
    const { items } = await team('depadmin');
    expect(lines.map((l) => l.split(',')[0])).toEqual(names({ items }));
    expect(lines.find((l) => l.startsWith('P sanch,'))).toBe('P sanch,no-sanch,BSC Sanchalak,Alpha (mandal); Beta (mandal),3,2,0,1,0,1,67');
    expect(lines.find((l) => l.startsWith('P mixed,'))).toBe('P mixed,no-mixed,BSC Sahsanchalak,Beta (mandal),1,1,0,0,0,0,100');
    expect(lines.join()).not.toMatch(/P other|P nirdb|@/);
    // The same search and filter as on the screen.
    expect((await csv('depadmin', `/learner/team/report/people.csv?designationId=${NIRDESHAK}`)).slice(1).map((l) => l.split(',')[0])).toEqual(['P nird1', 'P nird2']);
    expect((await csv('depadmin', '/learner/team/report/people.csv?q=beta')).slice(1).map((l) => l.split(',')[0])).toEqual(['P sanch', 'P mixed']);
  });

  it('TM-18 SW71: a name that looks like a formula is plain text in the file; nobody below gives only the heading; it needs a sign-in', async () => {
    await ds.query(`UPDATE "tenant_${SUB}".users SET name = '=1+1, "x"' WHERE id = $1`, [ids.nird2]);
    const lines = await csv('depadmin', '/learner/team/report/people.csv?q=no-nird2');
    await ds.query(`UPDATE "tenant_${SUB}".users SET name = 'P nird2' WHERE id = $1`, [ids.nird2]);
    expect(lines[1]).toMatch(/^"'=1\+1, ""x""",no-nird2,/);
    expect(await csv('nobody', '/learner/team/report/people.csv')).toHaveLength(1);
    expect(await csv('nobody', '/learner/team/report/courses.csv')).toHaveLength(1);
    for (const kind of ['people', 'courses']) await request(app.getHttpServer()).get(`/api/v1/learner/team/report/${kind}.csv`).set('Host', HOST).expect(401);
  });

  it('TM-12 SW58: a zone and a xetra with the same name are not mixed up', async () => {
    expect(names(await team('nirdb'))).toEqual(['P mixed', 'P other']);
    expect(names(await team('depadmin'))).not.toContain('P other');
    expect(names(await team('depadmin'))).not.toContain('P nirdb');
  });

  it('TM-13 SW63: a course ticked for a lower designation is in My Team of everybody above, also with nobody in that place', async () => {
    const make = async (title: string, designation: number, status = 'published') => {
      const id = (await call('post', '/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }, admin).expect(201)).body.id;
      await ds.query(`UPDATE "tenant_${SUB}".courses SET status = $2, published_at = now(), audience_genders = '{male,female}' WHERE id = $1`, [id, status]);
      await ds.query(`INSERT INTO "tenant_${SUB}".course_designations (course_id, designation_id) VALUES ($1, $2)`, [id, designation]);
      return id;
    };
    const AYOJAK = 25; // hierarchy 4: nobody here has it
    const id = await make('For Ayojak', AYOJAK);
    await make('Draft for Ayojak', AYOJAK, 'draft');
    const seen = async (key: string) => (await get(key, '/learner/team/courses')).items as Array<{ id: string; title: string; people: number; tickedFor: string[] }>;
    const card = (await seen('depadmin')).find((c) => c.title === 'For Ayojak');
    expect(card).toEqual({ id, title: 'For Ayojak', people: 0, completed: 0, inProgress: 0, notStarted: 0, ended: 0, late: 0, averagePercent: 0, tickedFor: ['Ayojak'] });
    expect((await seen('depadmin')).map((c) => c.title)).not.toContain('Draft for Ayojak');
    expect(await team('depadmin', `courseId=${id}`)).toMatchObject({ items: [], total: 0 });
    // Sanyojak is lower than Ayojak; a person without a designation is above nobody.
    expect((await seen('sanyojak')).map((c) => c.title)).not.toContain('For Ayojak');
    expect(await seen('nobody')).toEqual([]);
    // The menu shows My Team to a Nirdeshak with nobody below, once a course is for a lower designation.
    const nav = async (key: string) => (await call('get', '/learner/nav', undefined, cookies[key]).expect(200)).body.show_team;
    await team('nird2');
    expect(await nav('nird2')).toBe(false);
    const low = await make('For Sahsanchalak', SAHSANCHALAK);
    expect(await nav('nird2')).toBe(true);
    expect((await seen('nird2')).map((c) => [c.title, c.people])).toEqual([['For Sahsanchalak', 0]]);
    await ds.query(`DELETE FROM "tenant_${SUB}".courses WHERE id = ANY($1::uuid[])`, [[id, low]]);
  });

  it('TM-14 SW64: a course for a lower designation is shown only to people of a ticked gender; who has it below stays visible', async () => {
    const id = (await call('post', '/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Gender course', short_description: 'x' }, admin).expect(201)).body.id;
    await ds.query(`UPDATE "tenant_${SUB}".courses SET status = 'published', published_at = now() WHERE id = $1`, [id]);
    await ds.query(`INSERT INTO "tenant_${SUB}".course_designations (course_id, designation_id) VALUES ($1, 25)`, [id]);
    const gender = (g: string | null) => ds.query(`UPDATE "tenant_${SUB}".users SET gender = $2 WHERE id = $1`, [ids.depadmin, g]);
    const ticks = (g: string[]) => ds.query(`UPDATE "tenant_${SUB}".courses SET audience_genders = $2 WHERE id = $1`, [id, g]);
    const sees = async () => (await get('depadmin', '/learner/team/courses')).items.some((c: { id: string }) => c.id === id);
    await gender('male');
    await ticks(['female']);
    expect(await sees()).toBe(false);
    await ticks(['male']);
    expect(await sees()).toBe(true);
    await ticks(['male', 'female']);
    expect(await sees()).toBe(true);
    await ticks([]); // no gender ticked: nobody
    expect(await sees()).toBe(false);
    await ticks(['male']);
    await gender(null);
    expect(await sees()).toBe(false);
    // Somebody below has it: the progress is shown whatever the gender.
    const [a] = await ds.query(`SELECT id FROM "tenant_${SUB}".users WHERE name = 'Asha Admin'`);
    await ds.query(`INSERT INTO "tenant_${SUB}".enrolments (course_id, user_id, source_type, enrolled_by, status) VALUES ($1, $2, 'individual', $3, 'active')`, [id, ids.nird1, a.id]);
    expect(await sees()).toBe(true);
    await ds.query(`DELETE FROM "tenant_${SUB}".enrolments WHERE course_id = $1`, [id]);
    await ds.query(`DELETE FROM "tenant_${SUB}".courses WHERE id = $1`, [id]);
  });

  it('TM-07 SW52: a deactivated person is left out; the menu call says who has people below', async () => {
    const nav = async (key: string) => (await call('get', '/learner/nav', undefined, cookies[key]).expect(200)).body.show_team;
    await team('nobody');
    expect(await nav('depadmin')).toBe(true);
    expect(await nav('sahsanch')).toBe(false);
    expect(await nav('nobody')).toBe(false);
    await call('post', `/users/${ids.nird2}/deactivate`, {}, admin).expect((r) => expect(r.status).toBeLessThan(300));
    expect(names(await team('depadmin'))).not.toContain('P nird2');
  });
});
