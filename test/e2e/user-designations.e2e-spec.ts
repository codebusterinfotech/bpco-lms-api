// test/e2e/user-designations.e2e-spec.ts
//
// SW48 (user 2026-12-28): the admin gives a person designations by place. One person can hold
// several, in several mandals. They are stored in user_places (SW31); users.designation shows the
// highest one. The places here are made up.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailService } from '../../src/common/services/mail.service';
import { importPlaces, PlaceRow } from '../../src/database/places-import';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

const place = (id: number, type: PlaceRow['type'], parent_id: number | null, lft: number, rgt: number, more: Partial<PlaceRow> = {}): PlaceRow => ({
  id, type, kind: type, name: `Place ${id}`, name_g: null, wing: 'male', parent_id, lft, rgt, is_pr_mandal: false, reg_no: null, print_order: null, ...more,
});
const LIST: PlaceRow[] = [
  place(2, 'department', null, 1, 20),
  place(20, 'region', 2, 2, 19, { name: 'Test Region' }),
  place(30, 'zone', 20, 3, 18, { name: 'Test Zone' }),
  place(40, 'xetra', 30, 4, 17, { name: 'Test Xetra' }),
  place(50, 'mandal', 40, 5, 6, { kind: 'BSC Mandal', name: 'Alpha', name_g: 'આલ્ફા' }),
  place(51, 'mandal', 40, 7, 8, { kind: 'BSC Mandal', name: 'Beta' }),
  place(52, 'mandal', 40, 9, 10, { kind: 'BSC Mandal', name: 'Alpha', wing: 'female' }),
  place(53, 'mandal', 40, 11, 12, { kind: 'BSS Mandal', name: '100%_pure' }),
];
// Of the company's list (SW20): Nirdeshak 8, Bal Nirikshak 10, BSC Sanchalak 11.
const NIRDESHAK = 6, BAL_NIRIKSHAK = 8, SANCHALAK = 9;

describe('SW48 designations of a person, by place', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'postsco';
  const HOST = hostFor(SUB);
  const ADMIN = { email: 'admin@postsco.test', password: 'Admin@12345' };
  let cookie = '';

  const signIn = async (who: { email: string; password: string }) =>
    cookiesFrom((await request(app.getHttpServer()).post('/api/v1/auth/login').set('Host', HOST).send(who).expect(200)).headers['set-cookie'] as unknown as string[]);
  const call = (method: 'get' | 'post' | 'patch' | 'delete', url: string, body?: object, as = cookie) => {
    const r = request(app.getHttpServer())[method](`/api/v1${url}`).set('Host', HOST).set('Cookie', as);
    return body ? r.send(body) : r;
  };
  const add = async (key: string, extra: object = {}) =>
    (await call('post', '/users', { email: `${key}@postsco.test`, name: `Person ${key}`, roles: ['learner'], employeeId: `no-${key}`, ...extra }).expect(201)).body.id as string;
  const give = (id: string, designationId: unknown, placeIds: unknown) => call('post', `/users/${id}/designations`, { designationId, placeIds } as object);
  const shown = async (id: string) => (await call('get', `/users/${id}`).expect(200)).body.designation;
  const pairs = (body: { items: Array<{ place: { id: number }; designation: { id: number } }> }) => body.items.map((i) => [i.place.id, i.designation.id]);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async () => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Posts Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Asha Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    await ds.transaction(async (m) => {
      await m.query(`SET LOCAL search_path TO "tenant_${SUB}", public`);
      await importPlaces(m, LIST);
    });
    cookie = await signIn(ADMIN);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('UDS-01 SW48: one person holds designations in several mandals; the highest is the one shown', async () => {
    const id = await add('many', { gender: 'male' });
    expect((await call('get', `/users/${id}/designations`).expect(200)).body).toMatchObject({ user: { id, name: 'Person many', gender: 'male' }, items: [] });
    expect(pairs((await give(id, SANCHALAK, [50, 51]).expect(200)).body)).toEqual([[50, SANCHALAK], [51, SANCHALAK]]);
    expect(await shown(id)).toBe('BSC Sanchalak');
    const res = (await give(id, NIRDESHAK, [40]).expect(200)).body;
    expect(pairs(res)).toEqual([[40, NIRDESHAK], [50, SANCHALAK], [51, SANCHALAK]]);
    expect(res.designation).toBe('Nirdeshak');
    expect(await shown(id)).toBe('Nirdeshak');
    expect(res.items[1]).toEqual({
      place: { id: 50, type: 'mandal', kind: 'BSC Mandal', name: 'Alpha', nameG: 'આલ્ફા', wing: 'male', path: ['Test Xetra', 'Test Zone', 'Test Region'] },
      designation: { id: SANCHALAK, name: 'BSC Sanchalak', dgName: expect.any(String) },
    });
  });

  it('UDS-02 SW48: two designations in the same mandal are fine; the same one again changes nothing', async () => {
    const id = await add('same');
    await give(id, SANCHALAK, [50]).expect(200);
    await give(id, BAL_NIRIKSHAK, [50]).expect(200);
    expect(pairs((await give(id, SANCHALAK, [50, 50]).expect(200)).body)).toEqual([[50, BAL_NIRIKSHAK], [50, SANCHALAK]]);
    const logs = await ds.query(`SELECT details FROM "tenant_${SUB}".audit_logs WHERE action = 'user.designation_assigned' AND entity_id = $1 ORDER BY created_at`, [id]);
    expect(logs.map((l: { details: object }) => l.details)).toEqual([
      { designation: 'BSC Sanchalak', places: ['Alpha'] },
      { designation: 'Bal Nirikshak', places: ['Alpha'] },
    ]);
  });

  it('UDS-03 SW48: one is taken away, the rest stay; the shown one follows, and is empty after the last', async () => {
    const id = await add('less');
    await give(id, NIRDESHAK, [40]).expect(200);
    await give(id, SANCHALAK, [50]).expect(200);
    const res = (await call('delete', `/users/${id}/designations/40/${NIRDESHAK}`).expect(200)).body;
    expect(pairs(res)).toEqual([[50, SANCHALAK]]);
    expect(await shown(id)).toBe('BSC Sanchalak');
    await call('delete', `/users/${id}/designations/40/${NIRDESHAK}`).expect(404);
    await call('delete', `/users/${id}/designations/50/${SANCHALAK}`).expect(200);
    expect(await shown(id)).toBeNull();
    const [log] = await ds.query(`SELECT details FROM "tenant_${SUB}".audit_logs WHERE action = 'user.designation_removed' AND entity_id = $1 ORDER BY created_at LIMIT 1`, [id]);
    expect(log.details).toEqual({ designation: 'Nirdeshak', places: ['Test Xetra'] });
  });

  it('UDS-04 SW48: a wrong place, designation, person or empty list is refused and nothing is stored', async () => {
    const id = await add('bad');
    await give(id, SANCHALAK, [50, 999]).expect(404);
    await give(id, 999, [50]).expect(404);
    await give(id, SANCHALAK, []).expect(400);
    await give(id, SANCHALAK, ['x']).expect(400);
    await give(id, null, [50]).expect(400);
    await give('11111111-1111-4111-8111-111111111111', SANCHALAK, [50]).expect(404);
    await call('get', '/users/nobody/designations').expect(400);
    expect((await call('get', `/users/${id}/designations`).expect(200)).body.items).toEqual([]);
  });

  it('UDS-05 SW48: with designations by place, the free text on "Edit user" cannot say something else', async () => {
    const id = await add('text', { designation: 'Helper' });
    expect((await call('patch', `/users/${id}`, { designation: 'Senior helper' }).expect(200)).body.designation).toBe('Senior helper');
    await give(id, SANCHALAK, [50]).expect(200);
    await call('patch', `/users/${id}`, { designation: 'Boss' }).expect(409);
    expect((await call('patch', `/users/${id}`, { designation: 'BSC Sanchalak', mobile: '1' }).expect(200)).body).toMatchObject({ designation: 'BSC Sanchalak', mobile: '1' });
  });

  it('UDS-06 SW48: places are found by name, in either language, by type and by wing', async () => {
    const find = async (query: string) => { const b = (await call('get', `/places?${query}`).expect(200)).body; return { ids: b.items.map((p: { id: number }) => p.id), total: b.totalItems }; };
    expect(await find('type=mandal')).toEqual({ ids: [53, 50, 52, 51], total: 4 });
    expect((await find('type=mandal&q=alp')).ids).toEqual([50, 52]);
    expect((await find('type=mandal&q=alp&wing=male')).ids).toEqual([50]);
    expect((await find(`q=${encodeURIComponent('આલ્')}`)).ids).toEqual([50]);
    expect((await find('type=mandal&q=xetra')).ids).toEqual([53, 50, 52, 51]); // by the place above it
    expect((await find(`q=${encodeURIComponent('%_')}`)).ids).toEqual([53]);
    await call('get', '/places?type=village').expect(400);
  });

  it('UDS-07 SW48: the overview lists people with all their designations, and filters', async () => {
    const list = async (query = '') => (await call('get', `/designation-assignments?${query}`).expect(200)).body;
    const names = (b: { items: Array<{ user: { name: string } }> }) => b.items.map((i) => i.user.name);
    const many = await list('q=no-many');
    expect(many).toMatchObject({ page: 1, totalItems: 1 });
    expect(pairs(many.items[0])).toEqual([[40, NIRDESHAK], [50, SANCHALAK], [51, SANCHALAK]]);
    expect(names(await list('q=beta'))).toEqual(['Person many']);
    expect(names(await list(`designationId=${BAL_NIRIKSHAK}`))).toEqual(['Person same']);
    expect(names(await list('show=several'))).toEqual(['Person many', 'Person same']);
    expect(names(await list('show=none'))).toEqual(['Asha Admin', 'Person bad', 'Person less']);
    const page = await list('pageSize=2&page=2');
    expect(page).toMatchObject({ page: 2, pageSize: 2, totalItems: 6 });
    expect(page.items).toHaveLength(2);
  });

  it('UDS-08 SW48: only an admin reads or changes this', async () => {
    const id = await add('plain', { password: 'Learner@12345' });
    const as = await signIn({ email: 'plain@postsco.test', password: 'Learner@12345' });
    await call('get', `/users/${id}/designations`, undefined, as).expect(403);
    await call('post', `/users/${id}/designations`, { designationId: SANCHALAK, placeIds: [50] }, as).expect(403);
    await call('delete', `/users/${id}/designations/50/${SANCHALAK}`, undefined, as).expect(403);
    await call('get', '/places', undefined, as).expect(403);
    await call('get', '/designation-assignments', undefined, as).expect(403);
  });

  it('UDS-09 SW54: a person with one designation gets another one in the same place from "Edit user"', async () => {
    const id = await add('swap');
    await give(id, SANCHALAK, [50]).expect(200);
    expect((await call('patch', `/users/${id}`, { designation: 'Nirdeshak' }).expect(200)).body.designation).toBe('Nirdeshak');
    const now = (await call('get', `/users/${id}/designations`).expect(200)).body;
    expect(pairs(now)).toEqual([[50, NIRDESHAK]]);
    expect(now.designation).toBe('Nirdeshak');
    const logs = await ds.query(`SELECT action, details FROM "tenant_${SUB}".audit_logs WHERE action LIKE 'user.designation%' AND entity_id = $1`, [id]);
    expect(logs).toHaveLength(3);
    expect(logs).toEqual(expect.arrayContaining([
      { action: 'user.designation_removed', details: { designation: 'BSC Sanchalak', places: ['Alpha'] } },
      { action: 'user.designation_assigned', details: { designation: 'Nirdeshak', places: ['Alpha'] } },
    ]));
    // Emptying it is a removal: that is done on the Designations tab, where it asks first.
    await call('patch', `/users/${id}`, { designation: null }).expect(409);
    expect(await shown(id)).toBe('Nirdeshak');
  });

  it('UDS-10 SW54: with several designations it is refused, and nothing else of the form is saved', async () => {
    const id = await add('swaps');
    await give(id, SANCHALAK, [50, 51]).expect(200);
    await call('patch', `/users/${id}`, { designation: 'Nirdeshak', name: 'Changed name' }).expect(409);
    expect(pairs((await call('get', `/users/${id}/designations`).expect(200)).body)).toEqual([[50, SANCHALAK], [51, SANCHALAK]]);
    expect((await call('get', `/users/${id}`).expect(200)).body).toMatchObject({ name: 'Person swaps', designation: 'BSC Sanchalak' });
  });
});
