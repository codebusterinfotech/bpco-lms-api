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
  place(42, 'xetra', 31, 14, 17, 'Xetra B1'),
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
    const course: string[] = [];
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
    expect(nird.courses).toEqual({ assigned: 0, completed: 0, overdue: 0 });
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
