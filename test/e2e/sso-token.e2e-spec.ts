// test/e2e/sso-token.e2e-spec.ts
//
// SW26 (user 2026-12-26): sign-in the way the client's own apps do it, and a test page for it.
// The client's main app sends a person's browser to <learner site>/sso?t=<token>; the token is
// "<person number>;<anything>;<unix seconds>", AES-CBC with a key both sides know (SSO_ENC_KEY).
// The learner app hands the token to POST /sso/token and gets the same one-time address as SW17.
// The person number is the Employee ID of a person the admin has added.
// The test page (SSO_TEST_PAGE=true) lists the designations with a sign-in button for a test
// person of each; it stands in for the client's app while that app is not connected.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { requestContext } from '../../src/common/context/async-context';
import { MailService } from '../../src/common/services/mail.service';
import { RedisService } from '../../src/common/services/redis.service';
import { ssoBadTokenCounter } from '../../src/common/sso';
import { makeSsoToken, readSsoToken } from '../../src/common/sso-token';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { SsoTestService } from '../../src/modules/sso/sso-test.service';
import { cookiesFrom, createTestApp, exchangeFrom, hostFor } from './helpers';

describe('SW26 sign-in with the token of the client apps, and its test page', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'ssotok26';
  const SCHEMA = `tenant_${SUB}`;
  const HOST = hostFor(SUB);
  const ADMIN = { email: 'admin@ssotok26.test', password: 'Admin@12345', name: 'Asha Admin' };
  const PW = 'Known@12345';
  const KEY_TEXT = 'e2e-sso-enc-key-0123456789abcdef'; // 32 characters
  const KEY = Buffer.from(KEY_TEXT);
  const ids: Record<string, string> = {};
  let tenantId = '';
  let adminCookie = '';

  const http = () => request(app.getHttpServer());
  const now = () => Math.floor(Date.now() / 1000);
  const token = (personNumber: string, at = now(), key = KEY) => makeSsoToken(personNumber, key, at, 'e2e');
  const enter = (t: unknown) => http().post('/api/v1/sso/token').set('Host', HOST).send({ t });
  const testList = () => http().get('/api/v1/sso/test/designations').set('Host', HOST);
  const testToken = (designationId: unknown) => http().post('/api/v1/sso/test/token').set('Host', HOST).send({ designation_id: designationId });
  const passwordLogin = (email: string, password = PW) => http().post('/api/v1/auth/login').set('Host', HOST).send({ email, password });
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', HOST).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', HOST).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', HOST).set('Cookie', cookie).send(body),
  });
  const set = (enc: string, testPage = '') => {
    process.env.SSO_ENC_KEY = enc;
    process.env.SSO_TEST_PAGE = testPage;
  };
  const on = () => set(KEY_TEXT);
  const off = () => set('');
  /** Runs code for this workspace outside a request, as the command line script does. */
  const inWorkspace = <T>(fn: () => Promise<T>): Promise<T> =>
    requestContext.run({ requestId: 'stk-e2e', tenantId, tenantSchema: SCHEMA, subdomain: SUB }, fn);
  const testPeople = async () =>
    ds.query(`SELECT u.name, u.employee_id, u.designation, u.status FROM "${SCHEMA}".users u WHERE u.employee_id LIKE 'SSOTEST-%' AND u.deleted_at IS NULL ORDER BY u.name`);
  /** Signs in through the one-time address and gives the session cookie. */
  const signInBy = async (url: string) => {
    const res = await exchangeFrom(app, url).expect(200);
    return { body: res.body, cookie: cookiesFrom(res.headers['set-cookie'] as unknown as string[]) };
  };

  beforeAll(async () => {
    process.env.SSO_API_KEY = '';
    off();
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async () => true);
    const tenant = await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Token Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    tenantId = tenant.id;
    adminCookie = cookiesFrom((await passwordLogin(ADMIN.email, ADMIN.password).expect(200)).headers['set-cookie'] as unknown as string[]);
    const admin = as(adminCookie);
    ids.admin = (await admin.get('/api/v1/me').expect(200)).body.user.id;
    const add = async (key: string, name: string, roles: string[], employeeId: string | null, withPassword = true) => {
      const body = { email: `${key}@ssotok26.test`, name, roles, ...(employeeId === null ? {} : { employeeId }), ...(withPassword ? { password: PW, mustChangePassword: false } : {}) };
      ids[key] = (await admin.post('/api/v1/users', body).expect(201)).body.id;
    };
    await add('karya', 'Kavi Karyakar', ['learner'], '50001');
    await add('pending', 'Pari Pending', ['learner'], '50002', false); // an invite that was never opened
    await add('gone', 'Dev Gone', ['learner'], '50003');
    await admin.post(`/api/v1/users/${ids.gone}/deactivate`).expect((r) => expect(r.status).toBeLessThan(300));
    await add('manager', 'Mona Manager', ['learner', 'manager'], '50004');
    await admin.patch(`/api/v1/users/${ids.admin}`, { employeeId: '50005' }).expect(200);
    await add('twin1', 'Tara Twin', ['learner'], '50006');
    await add('twin2', 'Tina Twin', ['learner'], '50006');
    await add('twostep', 'Tej Twostep', ['learner', 'instructor'], '50007');
    await ds.query(`UPDATE public.identities SET totp_enabled_at = now() WHERE id = (SELECT identity_id FROM "${SCHEMA}".users WHERE id = $1)`, [ids.twostep]);
    await add('spaced', 'Sam Spaced', ['learner'], ' 50008 '); // typed with spaces around it
    await add('plain', 'Pia Plain', ['learner'], null); // no Employee ID
  });

  afterAll(async () => {
    off();
    jest.restoreAllMocks();
    await app.close();
  });

  it('STK-01 SW26: with no key set the routes are not there and a learner signs in with a password as before', async () => {
    off();
    await enter(token('50001')).expect(404);
    await enter('anything').expect(404);
    await testList().expect(404);
    await testToken(14).expect(404);
    set('a-key-of-a-wrong-length'); // not 16, 24 or 32 characters: counts as not set
    await enter(token('50001')).expect(404);
    off();
    await passwordLogin('karya@ssotok26.test').expect(200);
  });

  it('STK-02 SW26: a token for the Employee ID of a learner gives a one-time address that signs that person in, as an SSO session', async () => {
    on();
    const res = await enter(token('50001')).expect(200);
    expect(res.body.expiresInSec).toBe(60);
    const url = new URL(res.body.url);
    expect(url.pathname).toBe('/auth/callback');
    expect(url.searchParams.get('exchange')).toMatch(/^[0-9a-f]{96}$/);

    const { body, cookie } = await signInBy(res.body.url);
    expect(body.user.email).toBe('karya@ssotok26.test');
    expect(body.passwordChangeRequired).toBe(false);
    expect((await as(cookie).get('/api/v1/me').expect(200)).body.user.name).toBe('Kavi Karyakar');
    const [session] = await ds.query(`SELECT auth_method FROM "${SCHEMA}".sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`, [ids.karya]);
    expect(session.auth_method).toBe('sso');
    const [event] = await ds.query(`SELECT event, result, method FROM "${SCHEMA}".sign_in_events WHERE user_id = $1 ORDER BY occurred_at DESC LIMIT 1`, [ids.karya]);
    expect(event).toMatchObject({ event: 'sign_in', result: 'success', method: 'sso' });
    // The one-time address works once, as in SW17.
    expect((await exchangeFrom(app, res.body.url).expect(401)).body.code).toBe('AUTH_EXCHANGE_TOKEN_INVALID');
    // An Employee ID typed with spaces around it is found too.
    expect((await signInBy((await enter(token('50008')).expect(200)).body.url)).body.user.email).toBe('spaced@ssotok26.test');
  });

  it('STK-03 SW26: a token that is too old, far ahead, made with another key or broken is refused, and says which', async () => {
    on();
    expect((await enter(token('50001', now() - 121)).expect(403)).body.code).toBe('SSO_TOKEN_EXPIRED');
    expect((await enter(token('50001', now() - 100)).expect(200)).body.url).toContain('exchange=');
    expect((await enter(token('50001', now() + 300)).expect(403)).body.code).toBe('SSO_TOKEN_INVALID');
    expect((await enter(token('50001', now(), Buffer.from('another-key-0123456789abcdefghij'))).expect(403)).body.code).toBe('SSO_TOKEN_INVALID');
    expect((await enter('not-a-token').expect(403)).body.code).toBe('SSO_TOKEN_INVALID');
    expect((await enter(token('50001').slice(0, -8)).expect(403)).body.code).toBe('SSO_TOKEN_INVALID');
    // Every token ends after 120 seconds, with no exception: a time from long ago is too old like any other.
    expect((await enter(token('50001', now() - 250000)).expect(403)).body.code).toBe('SSO_TOKEN_EXPIRED');
    // The request itself must be { t: "<text>" } and nothing else.
    await enter('').expect(400);
    await http().post('/api/v1/sso/token').set('Host', HOST).send({}).expect(400);
    await http().post('/api/v1/sso/token').set('Host', HOST).send({ t: token('50001'), email: 'karya@ssotok26.test' }).expect(400);
    await app.get(RedisService).del(ssoBadTokenCounter('127.0.0.1'));
    await app.get(RedisService).del(ssoBadTokenCounter('::ffff:127.0.0.1'));
    await app.get(RedisService).del(ssoBadTokenCounter('::1'));
  });

  it('STK-04 SW26: inside its 120 seconds a token can be used again, as in the client apps; each use gives a new one-time address', async () => {
    on();
    const t = token('50001');
    const first = (await enter(t).expect(200)).body.url;
    const second = (await enter(t).expect(200)).body.url;
    expect(first).not.toBe(second);
    await signInBy(first);
    await signInBy(second);
  });

  it('STK-05 SW26: only people the admin has added come in: an unknown number, a person switched off, an admin, two-step sign-in and a number that two people have are refused', async () => {
    on();
    const cases: Array<[string, number, string]> = [
      ['99991', 404, 'SSO_USER_NOT_FOUND'], // nobody has this Employee ID
      ['50003', 403, 'SSO_USER_BLOCKED'], // deactivated
      ['50005', 403, 'SSO_NOT_FOR_THIS_ACCOUNT'], // the workspace admin: password on the admin page
      ['50007', 403, 'SSO_NOT_FOR_THIS_ACCOUNT'], // two-step sign-in
      ['50006', 409, 'SSO_USER_AMBIGUOUS'], // two people have this Employee ID
    ];
    for (const [number, status, code] of cases) {
      const res = await enter(token(number)).expect(status);
      expect(res.body.code).toBe(code);
      expect(JSON.stringify(res.body)).not.toContain('exchange');
    }
    // A person with an admin-app role who is not the admin comes in (as in SW17).
    expect((await signInBy((await enter(token('50004')).expect(200)).body.url)).body.user.email).toBe('manager@ssotok26.test');
    // An empty Employee ID never matches: a token cannot name "nobody".
    expect((await enter(makeSsoToken(' ', KEY, now())).expect(403)).body.code).toBe('SSO_TOKEN_INVALID');
  });

  it('STK-06 SW26: a person whose invite was never opened is made active by the first sign-in from the app', async () => {
    on();
    const before = await ds.query(`SELECT status FROM "${SCHEMA}".users WHERE id = $1`, [ids.pending]);
    expect(before[0].status).toBe('pending_invite');
    const { body } = await signInBy((await enter(token('50002')).expect(200)).body.url);
    expect(body.user.email).toBe('pending@ssotok26.test');
    const after = await ds.query(`SELECT status FROM "${SCHEMA}".users WHERE id = $1`, [ids.pending]);
    expect(after[0].status).toBe('active');
  });

  it('STK-07 SW26: with this key set a learner has no password sign-in (as with the key of SW17); a manager keeps it', async () => {
    on();
    expect((await passwordLogin('karya@ssotok26.test').expect(403)).body.code).toBe('AUTH_SSO_REQUIRED');
    await passwordLogin('manager@ssotok26.test').expect(200);
    await passwordLogin(ADMIN.email, ADMIN.password).expect(200);
    off();
    await passwordLogin('karya@ssotok26.test').expect(200);
  });

  it('STK-08 SW26: twenty tokens that cannot be read from one address stop further calls for a while; tokens that are only too old do not count', async () => {
    on();
    const redis = app.get(RedisService);
    const clear = async () => {
      for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) await redis.del(ssoBadTokenCounter(ip));
    };
    await clear();
    try {
      for (let i = 0; i < 25; i++) await enter(token('50001', now() - 500 - i)).expect(403); // too old: not counted
      await enter(token('50001')).expect(200);
      for (let i = 0; i < 20; i++) await enter(`broken-token-${i}`).expect(403);
      const blocked = await enter(token('50001')).expect(429); // a good token waits too
      expect(blocked.body.code).toBe('AUTH_RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    } finally {
      await clear();
    }
    await enter(token('50001')).expect(200);
  });

  it('STK-09 SW26: while this sign-in is on, a person cannot change their own Employee ID; the admin can, on the user page', async () => {
    on();
    const { cookie } = await signInBy((await enter(token('50001')).expect(200)).body.url);
    const me = as(cookie);
    const refused = await me.patch('/api/v1/me', { employeeId: '50004' }).expect(403); // the manager's number
    expect(refused.body.code).toBe('EMPLOYEE_ID_LOCKED');
    expect((await me.patch('/api/v1/me', { employeeId: null }).expect(403)).body.code).toBe('EMPLOYEE_ID_LOCKED');
    await me.patch('/api/v1/me', { employeeId: '50001' }).expect(200); // the same number again: fine
    await me.patch('/api/v1/me', { name: 'Kavi K. Karyakar' }).expect(200);
    expect((await ds.query(`SELECT employee_id, name FROM "${SCHEMA}".users WHERE id = $1`, [ids.karya]))[0]).toEqual({ employee_id: '50001', name: 'Kavi K. Karyakar' });
    // The admin changes it on the user page; the old number then finds nobody and the new one finds the person.
    await as(adminCookie).patch(`/api/v1/users/${ids.karya}`, { employeeId: '50010' }).expect(200);
    expect((await enter(token('50001')).expect(404)).body.code).toBe('SSO_USER_NOT_FOUND');
    expect((await signInBy((await enter(token('50010')).expect(200)).body.url)).body.user.email).toBe('karya@ssotok26.test');
    await as(adminCookie).patch(`/api/v1/users/${ids.karya}`, { employeeId: '50001' }).expect(200);
    // With the sign-in off the product is as before: a person can change it.
    off();
    const plain = as(cookiesFrom((await passwordLogin('plain@ssotok26.test').expect(200)).headers['set-cookie'] as unknown as string[]));
    await plain.patch('/api/v1/me', { employeeId: 'E-77' }).expect(200);
    await plain.patch('/api/v1/me', { employeeId: null }).expect(200);
  });

  it('STK-10 SW26: the test page is closed unless its own switch is on, also with the key set', async () => {
    on(); // the key, without SSO_TEST_PAGE
    await testList().expect(404);
    await testToken(14).expect(404);
    set('', 'true'); // the switch, without the key
    await testList().expect(404);
    await testToken(14).expect(404);
  });

  it('STK-11 SW26: the command makes one test person for each designation, once; the test page lists them in the order of the list', async () => {
    set(KEY_TEXT, 'true');
    // Before the command: the designations are listed, none has a test person, and a button has nobody to sign in.
    const empty = (await testList().expect(200)).body.items;
    expect(empty).toHaveLength(27);
    expect(empty.every((d: { person: unknown }) => d.person === null)).toBe(true);
    expect((await testToken(14).expect(404)).body.code).toBe('SSO_TEST_PERSON_NOT_FOUND');

    const first = await inWorkspace(() => app.get(SsoTestService).ensurePeople());
    expect(first).toEqual({ made: 27, kept: 0 });
    const again = await inWorkspace(() => app.get(SsoTestService).ensurePeople());
    expect(again).toEqual({ made: 0, kept: 27 });

    const people = await testPeople();
    expect(people).toHaveLength(27);
    expect(people.find((p: { employee_id: string }) => p.employee_id === 'SSOTEST-14')).toEqual({ name: 'Test Pujya Sant', employee_id: 'SSOTEST-14', designation: 'Pujya Sant', status: 'pending_invite' });
    // Each is a learner and nothing more.
    const roles = await ds.query(`SELECT DISTINCT r.role FROM "${SCHEMA}".user_roles r JOIN "${SCHEMA}".users u ON u.id = r.user_id WHERE u.employee_id LIKE 'SSOTEST-%'`);
    expect(roles).toEqual([{ role: 'learner' }]);

    const items = (await testList().expect(200)).body.items;
    expect(items.map((d: { id: number }) => d.id).slice(0, 6)).toEqual([14, 12, 2, 32, 13, 34]);
    expect(items[0]).toEqual({ id: 14, name: 'Pujya Sant', dg_name: 'પૂજ્ય સંત', person: { name: 'Test Pujya Sant', number: 'SSOTEST-14' } });
    expect(items.every((d: { person: unknown }) => d.person !== null)).toBe(true);
    // The list tells nothing about the real people of the workspace.
    expect(JSON.stringify(items)).not.toContain('Karyakar');
    expect(JSON.stringify(items)).not.toContain('@');
  });

  it('STK-12 SW26: a button of the test page gives an address on the learner site with a real token; it signs in the test person of that designation', async () => {
    set(KEY_TEXT, 'true');
    const res = await testToken(25).expect(200);
    const url = new URL(res.body.url);
    expect(url.pathname).toBe('/sso');
    const t = url.searchParams.get('t')!;
    // What the page sends is what the client's app would send: this workspace's key reads it.
    expect(readSsoToken(t, KEY, now())).toMatchObject({ personNumber: 'SSOTEST-25' });

    const { body, cookie } = await signInBy((await enter(t).expect(200)).body.url);
    const [d25] = await ds.query(`SELECT name FROM "${SCHEMA}".designations WHERE id = 25`);
    expect(body.user.name).toBe(`Test ${d25.name}`);
    const me = (await as(cookie).get('/api/v1/me').expect(200)).body.user;
    expect(me.designation).toBe(d25.name);
    expect(me.roles).toEqual(['learner']);
    expect((await testPeople()).find((p: { employee_id: string }) => p.employee_id === 'SSOTEST-25').status).toBe('active'); // the first sign-in made it active

    // The page can only name a designation: nothing else is taken, and an unknown one is refused.
    expect((await testToken(999).expect(404)).body.code).toBe('SSO_TEST_DESIGNATION_NOT_FOUND');
    await testToken('fourteen').expect(400);
    await testToken(1.5).expect(400);
    await http().post('/api/v1/sso/test/token').set('Host', HOST).send({ designation_id: 14, employee_id: '50001' }).expect(400);
    await http().post('/api/v1/sso/test/token').set('Host', HOST).send({}).expect(400);
  });

  it('STK-13 SW26: a designation added to the list later gets its test person from the next run of the command; a test person the admin switched off is refused', async () => {
    set(KEY_TEXT, 'true');
    await ds.query(`INSERT INTO "${SCHEMA}".designations (id, name, g_shortcode, dg_name, hierarchy) VALUES (40, 'Sah-Nirixak', NULL, 'Sah-Nirixak', 30)`);
    const added = (await testList().expect(200)).body.items;
    expect(added).toHaveLength(28);
    expect(added[27]).toEqual({ id: 40, name: 'Sah-Nirixak', dg_name: 'Sah-Nirixak', person: null }); // last by its hierarchy number
    expect((await testToken(40).expect(404)).body.code).toBe('SSO_TEST_PERSON_NOT_FOUND');
    expect(await inWorkspace(() => app.get(SsoTestService).ensurePeople())).toEqual({ made: 1, kept: 27 });
    expect((await testList().expect(200)).body.items[27].person).toEqual({ name: 'Test Sah-Nirixak', number: 'SSOTEST-40' });
    await signInBy((await enter(new URL((await testToken(40).expect(200)).body.url).searchParams.get('t')!).expect(200)).body.url);

    // The admin switches a test person off on the Users page: the button still shows, the sign-in is refused.
    const [zonal] = await ds.query(`SELECT id FROM "${SCHEMA}".users WHERE employee_id = 'SSOTEST-31'`);
    await as(adminCookie).post(`/api/v1/users/${zonal.id}/deactivate`).expect((r) => expect(r.status).toBeLessThan(300));
    const t = new URL((await testToken(31).expect(200)).body.url).searchParams.get('t')!;
    expect((await enter(t).expect(403)).body.code).toBe('SSO_USER_BLOCKED');
  });
});
