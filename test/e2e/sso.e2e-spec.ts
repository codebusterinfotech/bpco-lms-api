// test/e2e/sso.e2e-spec.ts
//
// SW17 Sign-in from the client's own app (client copy). With SSO_API_KEY set, the client's
// app (its server) asks POST /sso/login-link for a person by email and gets a one-time
// address that signs that person in. People who are only learners can then sign in no other
// way. Without the key the product is unchanged: every other spec runs that way.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cookiesFrom, createTestApp, exchangeFrom, hostFor } from './helpers';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { ssoBadKeyCounter } from '../../src/common/sso';
import { RedisService } from '../../src/common/services/redis.service';
import { MailService } from '../../src/common/services/mail.service';
import { IdentityService } from '../../src/database/identity/identity.service';
import { sessionSettings } from '../../src/modules/auth/auth.constants';
import { TEST_TENANTS } from '../setup/test-env';

const MAIN = TEST_TENANTS.main;
const HOST = hostFor(MAIN.subdomain);
const SCHEMA = `tenant_${MAIN.subdomain}`;
const KEY = 'sso-e2e-key-0123456789abcdefghijklmnopqrstuv';
const PW = 'Person@12345';
const who = (name: string) => `${name}@sso-sw17.test`;

describe('SW17 sign-in from the client app (SSO)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const ids: Record<string, string> = {};
  const sentMail: { to: string; text: string }[] = [];
  const identityIds: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const turnOn = () => {
    process.env.SSO_API_KEY = KEY;
  };
  const turnOff = () => {
    process.env.SSO_API_KEY = '';
  };
  const askLink = (email: string, key: string | null = KEY) => {
    const req = http().post('/api/v1/sso/login-link').set('Host', HOST).send({ email });
    return key === null ? req : req.set('Authorization', `Bearer ${key}`);
  };
  const passwordLogin = (email: string, password = PW) => http().post('/api/v1/auth/login').set('Host', HOST).send({ email, password });
  const me = (cookie: string) => http().get('/api/v1/me').set('Host', HOST).set('Cookie', cookie);

  /** A person of the main test workspace, used only by this spec. */
  async function addPerson(name: string, status: string, roles: string[], withPassword: boolean): Promise<void> {
    const email = who(name);
    const { identity } = await app.get(IdentityService).findOrCreate(ds.manager, email, withPassword ? await bcrypt.hash(PW, 10) : null);
    const [tenant] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [MAIN.subdomain]);
    const [u] = await ds.query(
      `INSERT INTO "${SCHEMA}".users (email_hash, email_enc, name, status, identity_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [emailHash(email), encryptEmail(email), `SSO ${name}`, status, identity.id],
    );
    for (const role of roles) await ds.query(`INSERT INTO "${SCHEMA}".user_roles (user_id, role) VALUES ($1, $2)`, [u.id, role]);
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id) VALUES ($1, $2, $3, $4, $5, $6)`,
      [emailHash(email), encryptEmail(email), tenant.id, u.id, status, identity.id],
    );
    ids[name] = u.id;
    identityIds[name] = identity.id;
  }

  beforeAll(async () => {
    turnOff();
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (m) => {
      sentMail.push({ to: String(m.to), text: String(m.text ?? '') });
      return true;
    });
    await addPerson('learner', 'active', ['learner'], true);
    await addPerson('second', 'active', ['learner'], true);
    await addPerson('newbie', 'pending_invite', ['learner'], false);
    await addPerson('gone', 'deactivated', ['learner'], false);
    await addPerson('manager', 'active', ['learner', 'manager'], true);
    await addPerson('twostep', 'active', ['learner', 'instructor'], true);
    await ds.query(`UPDATE public.identities SET totp_enabled_at = now() WHERE id = $1`, [identityIds.twostep]);
  });

  afterAll(async () => {
    turnOff();
    process.env.SSO_KEEP_SIGNED_IN = '';
    jest.restoreAllMocks();
    await app.close();
  });

  it('SSO-01 SW17: with no key set the route is not there and a learner signs in with a password as before', async () => {
    turnOff();
    await askLink(who('learner')).expect(404);
    await askLink('not-an-email').expect(404); // the route is not there, whatever is sent
    process.env.SSO_API_KEY = 'too-short-to-count'; // under 32 characters: counts as not set
    await askLink(who('learner'), 'too-short-to-count').expect(404);
    turnOff();
    await passwordLogin(who('learner')).expect(200);
  });

  it('SSO-02 SW17: a call without the key or with a wrong key is refused', async () => {
    turnOn();
    const none = await askLink(who('learner'), null).expect(401);
    expect(none.body.code).toBe('SSO_KEY_INVALID');
    const wrong = await askLink(who('learner'), `${KEY}x`).expect(401);
    expect(wrong.body.code).toBe('SSO_KEY_INVALID');
    // the key is checked before anything in the body is looked at
    const badBody = await askLink('not-an-email', null).expect(401);
    expect(badBody.body.code).toBe('SSO_KEY_INVALID');
    expect(JSON.stringify(wrong.body)).not.toContain('exchange');
  });

  it('SSO-03 SW17: an email that is not a person here gets no link', async () => {
    turnOn();
    const res = await askLink('nobody@sso-sw17.test').expect(404);
    expect(res.body.code).toBe('SSO_USER_NOT_FOUND');
    await askLink('not-an-email').expect(400);
  });

  it('SSO-04 SW17: a learner gets a one-time address; it signs in once, as an SSO session', async () => {
    turnOn();
    const res = await askLink(who('learner').toUpperCase()).expect(200); // the email is matched without case
    expect(res.body.expiresInSec).toBe(60);
    const url = new URL(res.body.url);
    expect(url.hostname.split('.')[0]).toBe(MAIN.subdomain);
    expect(url.pathname).toBe('/auth/callback');
    expect(url.searchParams.get('exchange')).toMatch(/^[0-9a-f]{96}$/);

    const signIn = await exchangeFrom(app, res.body.url).expect(200);
    expect(signIn.body.user.email).toBe(who('learner'));
    expect(signIn.body.redirectTo).toBe('/');
    expect(signIn.body.passwordChangeRequired).toBe(false);
    const cookie = cookiesFrom(signIn.headers['set-cookie'] as unknown as string[]);
    await me(cookie).expect(200);

    const [session] = await ds.query(
      `SELECT auth_method FROM "${SCHEMA}".sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [ids.learner],
    );
    expect(session.auth_method).toBe('sso');
    const [event] = await ds.query(
      `SELECT event, result, method FROM "${SCHEMA}".sign_in_events WHERE user_id = $1 ORDER BY occurred_at DESC LIMIT 1`,
      [ids.learner],
    );
    expect(event).toMatchObject({ event: 'sign_in', result: 'success', method: 'sso' });

    // the address works once
    const again = await exchangeFrom(app, res.body.url).expect(401);
    expect(again.body.code).toBe('AUTH_EXCHANGE_TOKEN_INVALID');
  });

  it('SSO-05 SW17: a deactivated person, a workspace admin and a person with two-step sign-in get no link', async () => {
    turnOn();
    const gone = await askLink(who('gone')).expect(403);
    expect(gone.body.code).toBe('SSO_USER_BLOCKED');
    const admin = await askLink(MAIN.email).expect(403);
    expect(admin.body.code).toBe('SSO_NOT_FOR_THIS_ACCOUNT');
    const twoStep = await askLink(who('twostep')).expect(403);
    expect(twoStep.body.code).toBe('SSO_NOT_FOR_THIS_ACCOUNT');
  });

  it('SSO-06 SW17: a person whose invite is still open is made active by the first link', async () => {
    turnOn();
    const res = await askLink(who('newbie')).expect(200);
    const [user] = await ds.query(`SELECT status, invite_accepted_at FROM "${SCHEMA}".users WHERE id = $1`, [ids.newbie]);
    expect(user.status).toBe('active');
    expect(user.invite_accepted_at).not.toBeNull();
    const [dir] = await ds.query(`SELECT status FROM public.user_directory WHERE tenant_user_id = $1`, [ids.newbie]);
    expect(dir.status).toBe('active');
    const signIn = await exchangeFrom(app, res.body.url).expect(200);
    expect(signIn.body.user.email).toBe(who('newbie'));
  });

  it('SSO-07 SW17: with SSO on, a learner cannot sign in with a password; a manager and the admin still can', async () => {
    turnOn();
    const learner = await passwordLogin(who('second')).expect(403);
    expect(learner.body.code).toBe('AUTH_SSO_REQUIRED');
    expect(learner.headers['set-cookie']).toBeUndefined();
    const [event] = await ds.query(
      `SELECT result, reason FROM "${SCHEMA}".sign_in_events WHERE user_id = $1 ORDER BY occurred_at DESC LIMIT 1`,
      [ids.second],
    );
    expect(event).toMatchObject({ result: 'failed', reason: 'wrong_auth_method' });
    // a wrong password still gets the usual answer, so the reply does not show who is a learner
    const wrong = await passwordLogin(who('second'), 'Wrong@12345').expect(401);
    expect(wrong.body.code).toBe('AUTH_INVALID_CREDENTIALS');

    await passwordLogin(who('manager')).expect(200);
    await passwordLogin(MAIN.email, MAIN.password).expect(200);
    // a manager may also come in from the app
    const link = await askLink(who('manager')).expect(200);
    await exchangeFrom(app, link.body.url).expect(200);
  });

  it('SSO-08 SW17: an SSO session is not asked to choose a password, even when the admin set "must change"', async () => {
    turnOn();
    await ds.query(`UPDATE public.identities SET must_change_password = true WHERE id = $1`, [identityIds.learner]);
    const link = await askLink(who('learner')).expect(200);
    const signIn = await exchangeFrom(app, link.body.url).expect(200);
    expect(signIn.body.passwordChangeRequired).toBe(false);
    await me(cookiesFrom(signIn.headers['set-cookie'] as unknown as string[])).expect(200);
    await ds.query(`UPDATE public.identities SET must_change_password = false WHERE id = $1`, [identityIds.learner]);
  });

  it('SSO-09 SW17: a lock from wrong passwords does not keep a learner out of SSO', async () => {
    turnOn();
    await ds.query(`UPDATE public.identities SET locked_until = now() + interval '10 minutes', failed_login_count = 5 WHERE id = $1`, [
      identityIds.learner,
    ]);
    const link = await askLink(who('learner')).expect(200);
    await exchangeFrom(app, link.body.url).expect(200);
    await ds.query(`UPDATE public.identities SET locked_until = NULL, failed_login_count = 0 WHERE id = $1`, [identityIds.learner]);
  });

  it('SSO-10 SW17: twenty wrong keys from one address stop further calls for a while, the right key too', async () => {
    turnOn();
    const redis = app.get(RedisService);
    // supertest calls come from the loopback address, in one of its spellings
    const clear = async () => {
      for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) await redis.del(ssoBadKeyCounter(ip));
    };
    await clear();
    try {
      for (let i = 0; i < 20; i++) await askLink(who('learner'), `wrong-key-${i}-0123456789abcdefghijklmnop`).expect(401);
      const blocked = await askLink(who('learner')).expect(429);
      expect(blocked.body.code).toBe('AUTH_RATE_LIMITED');
    } finally {
      await clear();
    }
    await askLink(who('learner')).expect(200);
  });

  it('SSO-11 SW17: an SSO session is a short one; with SSO_KEEP_SIGNED_IN it is the long one of "Keep me signed in"', async () => {
    turnOn();
    const signInOnce = async () => {
      const res = await exchangeFrom(app, (await askLink(who('second')).expect(200)).body.url).expect(200);
      const [s] = await ds.query(
        `SELECT persistent, expires_at FROM "${SCHEMA}".sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [ids.second],
      );
      const refresh = (res.headers['set-cookie'] as unknown as string[]).find((c) => /refresh/i.test(c.split('=')[0])) ?? '';
      return { persistent: s.persistent as boolean, hours: (new Date(s.expires_at).getTime() - Date.now()) / 3_600_000, refresh };
    };
    const { notKeptHours, learnerDays } = sessionSettings();

    const short = await signInOnce();
    expect(short.persistent).toBe(false);
    expect(short.hours).toBeGreaterThan(notKeptHours - 0.1);
    expect(short.hours).toBeLessThanOrEqual(notKeptHours);
    expect(short.refresh).not.toMatch(/Max-Age|Expires/i); // a cookie that ends with the browser

    process.env.SSO_KEEP_SIGNED_IN = 'true';
    try {
      const long = await signInOnce();
      expect(long.persistent).toBe(true);
      expect(long.hours).toBeGreaterThan(24 * learnerDays - 0.1);
      expect(long.refresh).toMatch(/Max-Age|Expires/i);
    } finally {
      process.env.SSO_KEEP_SIGNED_IN = '';
    }
  });

  it('SSO-12 SW17: with SSO on, a learner who accepts an invite mail is made active but gets no session there; the app link signs them in', async () => {
    turnOn();
    const admin = cookiesFrom((await passwordLogin(MAIN.email, MAIN.password).expect(200)).headers['set-cookie'] as unknown as string[]);
    const email = who('invited');
    await http().post('/api/v1/users').set('Host', HOST).set('Cookie', admin).send({ email, name: 'SSO invited', roles: ['learner'] }).expect(201);
    const token = [...sentMail].reverse().find((m) => m.to === email && /token=/.test(m.text))!.text.match(/token=([A-Za-z0-9_-]+)/)![1];

    const res = await http().post(`/api/v1/invites/${token}/accept`).set('Host', HOST).send({ password: PW }).expect(403);
    expect(res.body.code).toBe('AUTH_SSO_REQUIRED');
    const [person] = await ds.query(`SELECT status FROM "${SCHEMA}".users WHERE email_hash = $1`, [emailHash(email)]);
    expect(person.status).toBe('active');
    const sessions = await ds.query(
      `SELECT 1 FROM "${SCHEMA}".sessions s JOIN "${SCHEMA}".users u ON u.id = s.user_id WHERE u.email_hash = $1`,
      [emailHash(email)],
    );
    expect(sessions).toHaveLength(0);

    await exchangeFrom(app, (await askLink(email).expect(200)).body.url).expect(200);
  });
});
