// test/e2e/sso-token.e2e-spec.ts
//
// SW26 (user 2026-12-26): sign-in the way the client's own apps do it, and a test page for it.
// The client's main app sends a person's browser to <learner site>/sso?t=<token>; the token is
// "<person number>;<anything>;<unix seconds>", AES-CBC with a key both sides know (SSO_ENC_KEY).
// The learner app hands the token to POST /sso/token and gets the same one-time address as SW17.
// The person number is the Employee ID of a person the admin has added.
// The test page (SSO_TEST_PAGE=true) stands in for the client's app while that app is not
// connected. SW41: it lists the real learners with a sign-in button each, so it opens only
// with an access code (SSO_TEST_CODE).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailService } from '../../src/common/services/mail.service';
import { RedisService } from '../../src/common/services/redis.service';
import { ssoBadTestCodeCounter, ssoBadTokenCounter } from '../../src/common/sso';
import { makeSsoToken, readSsoToken } from '../../src/common/sso-token';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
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
  let adminCookie = '';

  const http = () => request(app.getHttpServer());
  const now = () => Math.floor(Date.now() / 1000);
  const token = (personNumber: string, at = now(), key = KEY) => makeSsoToken(personNumber, key, at, 'e2e');
  const enter = (t: unknown) => http().post('/api/v1/sso/token').set('Host', HOST).send({ t });
  const CODE = 'e2e-page-code'; // the access code of the test page
  const testList = (body: object = {}) => http().post('/api/v1/sso/test/people').set('Host', HOST).send({ code: CODE, ...body });
  const testToken = (number: unknown, code: unknown = CODE) => http().post('/api/v1/sso/test/token').set('Host', HOST).send({ code, number });
  const passwordLogin = (email: string, password = PW) => http().post('/api/v1/auth/login').set('Host', HOST).send({ email, password });
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', HOST).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', HOST).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', HOST).set('Cookie', cookie).send(body),
  });
  const set = (enc: string, testPage = '', testCode = '') => {
    process.env.SSO_ENC_KEY = enc;
    process.env.SSO_TEST_PAGE = testPage;
    process.env.SSO_TEST_CODE = testCode;
  };
  const on = () => set(KEY_TEXT);
  const off = () => set('');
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
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Token Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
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
    await testToken('50001').expect(404);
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

  it('STK-10 SW41: the test page is closed unless the key, its own switch and an access code are all set', async () => {
    for (const [enc, page, code] of [
      [KEY_TEXT, '', CODE], // no switch
      ['', 'true', CODE], // no key
      [KEY_TEXT, 'true', ''], // no access code: real people are never shown without one
      [KEY_TEXT, 'true', 'short'], // a code of fewer than 8 characters counts as none
    ]) {
      set(enc, page, code);
      await testList({ code: code || 'x' }).expect(404);
      await testToken('50001', code || 'x').expect(404);
    }
    set(KEY_TEXT, 'true', CODE);
    await testList().expect(200);
    await http().get('/api/v1/sso/test/designations').set('Host', HOST).expect(404); // the old list is gone
  });

  it('STK-11 SW41: the page lists the real learners with name, number and designation, and nobody who cannot use it', async () => {
    set(KEY_TEXT, 'true', CODE);
    await as(adminCookie).patch(`/api/v1/users/${ids.karya}`, { designation: 'Nirdeshak' }).expect(200);
    const { body } = await testList().expect(200);
    // Left out: switched off (50003), a manager (50004), the admin (50005), an instructor (50007), no number (Pia).
    expect(body.items.map((p: { number: string }) => p.number).sort()).toEqual(['50001', '50002', '50006', '50006', '50008']);
    expect(body).toMatchObject({ total: 5, page: 1, limit: 50 });
    expect(body.items.find((p: { number: string }) => p.number === '50001')).toEqual({ name: 'Kavi K. Karyakar', number: '50001', designation: 'Nirdeshak' });
    expect(body.items.find((p: { number: string }) => p.number === '50002')).toEqual({ name: 'Pari Pending', number: '50002', designation: null });
    const names = body.items.map((p: { name: string }) => p.name);
    expect(names).toEqual([...names].sort());
    expect(JSON.stringify(body)).not.toContain('@'); // no email

    const find = async (q: string) => (await testList({ q }).expect(200)).body.items.map((p: { number: string }) => p.number);
    expect(await find('kavi')).toEqual(['50001']); // by name
    expect(await find(' 50002 ')).toEqual(['50002']); // by number
    expect(await find('nirdesh')).toEqual(['50001']); // by designation
    expect(await find('%')).toEqual([]); // a sign, not "everything"
    expect((await testList({ page: 2 }).expect(200)).body).toMatchObject({ items: [], total: 5, page: 2 });
    await testList({ page: 0 }).expect(400);
    await testList({ q: 'x'.repeat(101) }).expect(400);
  });

  it('STK-12 SW41: a Login button gives an address on the learner site with a real token that signs in that learner; nobody else can be named', async () => {
    set(KEY_TEXT, 'true', CODE);
    const url = new URL((await testToken('50001').expect(200)).body.url);
    expect(url.pathname).toBe('/sso');
    const t = url.searchParams.get('t')!;
    // What the page sends is what the client's app would send: this workspace's key reads it.
    expect(readSsoToken(t, KEY, now())).toMatchObject({ personNumber: '50001' });
    const { body, cookie } = await signInBy((await enter(t).expect(200)).body.url);
    expect(body.user.email).toBe('karya@ssotok26.test');
    expect((await as(cookie).get('/api/v1/me').expect(200)).body.user.roles).toEqual(['learner']);
    // A number typed with spaces around it on the user page works too.
    await testToken('50008').expect(200);
    for (const other of ['50003', '50004', '50005', '50007', '99999']) {
      expect((await testToken(other).expect(404)).body.code).toBe('SSO_TEST_PERSON_NOT_FOUND');
    }
    await testToken('').expect(400);
    await http().post('/api/v1/sso/test/token').set('Host', HOST).send({ code: CODE }).expect(400);
  });

  it('STK-13 SW41: a wrong access code shows nobody and is counted; after twenty the address waits, also with the right code', async () => {
    set(KEY_TEXT, 'true', CODE);
    const redis = app.get(RedisService);
    const clear = async () => {
      for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) await redis.del(ssoBadTestCodeCounter(ip));
    };
    await clear();
    try {
      const wrong = await testList({ code: 'not-the-code' }).expect(403);
      expect(wrong.body.code).toBe('SSO_TEST_CODE_WRONG');
      expect(JSON.stringify(wrong.body)).not.toContain('Kavi');
      expect((await testToken('50001', 'not-the-code').expect(403)).body.code).toBe('SSO_TEST_CODE_WRONG');
      await testList({ code: undefined }).expect(403);
      await testList({ code: [CODE] }).expect(403);
      await testList().expect(200);
      for (let i = 0; i < 16; i++) await testList({ code: `guess-number-${i}` }).expect(403);
      const blocked = await testList().expect(429);
      expect(blocked.body.code).toBe('AUTH_RATE_LIMITED');
      await testToken('50001').expect(429);
    } finally {
      await clear();
    }
    await testList().expect(200);
  });
});
