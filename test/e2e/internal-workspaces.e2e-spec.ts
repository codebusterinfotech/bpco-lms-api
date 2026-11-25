// test/e2e/internal-workspaces.e2e-spec.ts
//
// BP-2.2 / DEC-12, DEC-13, DEC-14, DEC-16: workspace endpoints for the
// marketing API. Covers docs/design/BP-2.2-internal-endpoints.md §3.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cookiesFrom, createTestApp, hostFor } from './helpers';
import { signInternalRequest } from '../../src/common/internal-signing';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { MailService } from '../../src/common/services/mail.service';
import { RedisService } from '../../src/common/services/redis.service';
import { IdentityService } from '../../src/database/identity/identity.service';
import { WorkspacePurgeService } from '../../src/modules/internal/workspace-purge.service';
import { EXCHANGE_KEY_PREFIX } from '../../src/modules/auth/auth.constants';

const KEY = { keyId: 'mk-test-1', secret: 'test-secret-one-0123456789abcdef' };
const API = 'api.localtest.me';
const BASE = '/api/v1/internal/workspaces';
const DAY = 86_400_000;
const LIMITS = { maxUsers: 5, storageGb: 1, features: {} };
const trialBody = (over: Record<string, unknown> = {}) => ({
  orderId: 'ord-trial-1',
  name: 'iwone',
  displayName: 'IW One Pvt Ltd',
  kind: 'trial',
  admin: { email: 'owner@iwone.test', name: 'Owner One' },
  limits: LIMITS,
  trialEndsAt: new Date(Date.now() + 14 * DAY).toISOString(),
  ...over,
});

describe('Internal workspace endpoints (BP-2.2)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let wsId = '';

  const http = () => request(app.getHttpServer());
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;
  /** A signed internal call; the body is signed as the exact bytes sent. */
  const call = (method: 'GET' | 'POST' | 'DELETE', path: string, body?: object) => {
    const raw = body === undefined ? '' : JSON.stringify(body);
    const headers = signInternalRequest({ method, path, body: raw, ...KEY });
    const verb = method === 'GET' ? 'get' : method === 'POST' ? 'post' : 'delete';
    const r = http()[verb](path).set('Host', API);
    for (const [k, v] of Object.entries(headers)) r.set(k, v);
    if (body !== undefined) r.set('Content-Type', 'application/json').send(raw);
    return r;
  };
  const tenantRow = async (id: string) => (await ds.query(`SELECT * FROM public.tenants WHERE id = $1`, [id]))[0];
  const addMember = async (sub: string, email: string, password: string, roles: string[]) => {
    const { identity } = await app.get(IdentityService).findOrCreate(ds.manager, email, await bcrypt.hash(password, 10));
    const [t] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [sub]);
    const [u] = await ds.query(
      `INSERT INTO "tenant_${sub}".users (email_hash, email_enc, name, status, identity_id)
       VALUES ($1, $2, 'Member', 'active', $3) RETURNING id`,
      [emailHash(email), encryptEmail(email), identity.id],
    );
    for (const role of roles) await ds.query(`INSERT INTO "tenant_${sub}".user_roles (user_id, role) VALUES ($1, $2)`, [u.id, role]);
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [emailHash(email), encryptEmail(email), t.id, u.id, identity.id],
    );
  };
  /** Signs in as the first admin through a login token (exchange on the workspace host). */
  const adminCookie = async (sub: string, id: string) => {
    const link = await call('POST', `${BASE}/${id}/login-token`, {}).expect(200);
    const token = new URL(link.body.url).searchParams.get('exchange');
    const res = await http().post('/api/v1/auth/exchange').set('Host', hostFor(sub)).send({ exchangeToken: token }).expect(200);
    return cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
  };

  beforeAll(async () => {
    process.env.INTERNAL_KEYS_FROM_MARKETING = `${KEY.keyId}:${KEY.secret}`;
    process.env.INTERNAL_ALLOWED_IPS = '';
    jest.spyOn(MailService.prototype, 'send').mockResolvedValue(true);
    app = await createTestApp();
    ds = app.get(DataSource);
  });

  afterAll(async () => {
    delete process.env.INTERNAL_KEYS_FROM_MARKETING;
    delete process.env.INTERNAL_ALLOWED_IPS;
    jest.restoreAllMocks();
    await app.close();
  });

  // ---------------------------------------------------------------------------
  describe('name check (DEC-14)', () => {
    it('free name is ok; taken, reserved and badly formed names say why', async () => {
      expect((await call('GET', `${BASE}/name-check?name=freshname`).expect(200)).body).toEqual({ ok: true, name: 'freshname' });
      expect((await call('GET', `${BASE}/name-check?name=testco`).expect(200)).body).toMatchObject({ ok: false, code: 'TAKEN' });
      expect((await call('GET', `${BASE}/name-check?name=admin`).expect(200)).body).toMatchObject({ ok: false, code: 'RESERVED' });
      expect((await call('GET', `${BASE}/name-check?name=a_b_c`).expect(200)).body).toMatchObject({ ok: false, code: 'BAD_FORMAT' });
      expect((await call('GET', `${BASE}/name-check?name=ab`).expect(200)).body).toMatchObject({ ok: false, code: 'TOO_SHORT' });
    });
  });

  // ---------------------------------------------------------------------------
  describe('create', () => {
    it('creates a trial workspace with the limits marketing sent', async () => {
      const res = await call('POST', BASE, trialBody()).expect(201);
      expect(res.body).toMatchObject({ subdomain: 'iwone', status: 'trial' });
      expect(res.body.adminUrl).toMatch(/^https:\/\/iwone\..+\/admin$/);
      wsId = res.body.workspaceId;

      const t = await tenantRow(wsId);
      expect(t).toMatchObject({ order_id: 'ord-trial-1', status: 'trial', kind: 'paid', max_users: 5, storage_gb: 1, name: 'IW One Pvt Ltd' });
      expect(new Date(t.trial_ends_at).getTime()).toBeGreaterThan(Date.now() + 13 * DAY);
      // Complete schema + first admin (no password yet: they come in by the login token).
      const [admin] = await ds.query(
        `SELECT u.id, i.password_hash FROM tenant_iwone.users u
           JOIN tenant_iwone.user_roles r ON r.user_id = u.id AND r.role = 'tenant_admin'
           JOIN public.identities i ON i.id = u.identity_id`,
      );
      expect(admin).toBeDefined();
      expect(admin.password_hash).toBeNull();
      const [audit] = await ds.query(
        `SELECT details FROM public.platform_audit_logs WHERE action = 'tenant.created' AND entity_id = $1`,
        [wsId],
      );
      expect(audit.details).toMatchObject({ orderId: 'ord-trial-1', by: 'internal:mk-test-1' });
      // SEC95: the reply names the owner's login, which the portal stores for the Billing jump.
      const [owner] = await ds.query(`SELECT id FROM public.identities WHERE email_hash = $1`, [emailHash('owner@iwone.test')]);
      expect(res.body.ownerIdentityId).toBe(owner.id);
    });

    it('same order id again: the same workspace, nothing new', async () => {
      const res = await call('POST', BASE, trialBody()).expect(200);
      expect(res.body.workspaceId).toBe(wsId);
      const [owner] = await ds.query(`SELECT id FROM public.identities WHERE email_hash = $1`, [emailHash('owner@iwone.test')]);
      expect(res.body.ownerIdentityId).toBe(owner.id); // SEC95: the same answer on a repeat
      expect((await ds.query(`SELECT count(*)::int n FROM public.tenants WHERE order_id = 'ord-trial-1'`))[0].n).toBe(1);
    });

    it('same order id with another name: 409 ORDER_ID_REUSED', async () => {
      const res = await call('POST', BASE, trialBody({ name: 'iwother' })).expect(409);
      expect(code(res)).toBe('ORDER_ID_REUSED');
    });

    it('name taken by another order: clean 409 NAME_TAKEN, nothing left behind', async () => {
      const res = await call('POST', BASE, trialBody({ orderId: 'ord-2', name: 'testco' })).expect(409);
      expect(code(res)).toBe('NAME_TAKEN');
      expect((await ds.query(`SELECT count(*)::int n FROM public.tenants WHERE order_id = 'ord-2'`))[0].n).toBe(0);
    });

    it('two parallel creates for one order: one workspace, both get it', async () => {
      const body = trialBody({ orderId: 'ord-race', name: 'iwrace', kind: 'paid', trialEndsAt: undefined });
      const [a, b] = await Promise.all([call('POST', BASE, body), call('POST', BASE, body)]);
      expect([a.status, b.status].sort()).toEqual([200, 201]);
      expect(a.body.workspaceId).toBe(b.body.workspaceId);
      expect(a.body.status).toBe('active');
      expect((await ds.query(`SELECT count(*)::int n FROM public.tenants WHERE subdomain = 'iwrace'`))[0].n).toBe(1);
    });

    it('refuses bad input: no limits, trial without an end date', async () => {
      const { limits: _l, ...noLimits } = trialBody({ orderId: 'ord-bad-1', name: 'iwbad' });
      await call('POST', BASE, noLimits).expect(400);
      await call('POST', BASE, trialBody({ orderId: 'ord-bad-2', name: 'iwbad', trialEndsAt: undefined })).expect(400);
      const { admin: _a, ...noAdmin } = trialBody({ orderId: 'ord-bad-3', name: 'iwbad' });
      await call('POST', BASE, noAdmin).expect(400);
      await call('POST', BASE, trialBody({ orderId: 'ord-bad-4', name: 'iwbad', limits: { storageGb: 1, features: {} } })).expect(400);
      expect((await ds.query(`SELECT count(*)::int n FROM public.tenants WHERE subdomain = 'iwbad'`))[0].n).toBe(0);
    });
  });

  // ---------------------------------------------------------------------------
  describe('login token (DEC-12 rule 4)', () => {
    it('works once, lands an admin on /admin, lives 30 seconds', async () => {
      const link = await call('POST', `${BASE}/${wsId}/login-token`, {}).expect(200);
      expect(link.body.url).toMatch(/^https:\/\/iwone\..+\/auth\/callback\?exchange=[a-f0-9]+$/);
      const token = new URL(link.body.url).searchParams.get('exchange')!;
      const ttl = await app.get(RedisService).ttl(EXCHANGE_KEY_PREFIX + token);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(30);

      const first = await http().post('/api/v1/auth/exchange').set('Host', hostFor('iwone')).send({ exchangeToken: token }).expect(200);
      expect(first.body.redirectTo).toBe('/admin');
      const again = await http().post('/api/v1/auth/exchange').set('Host', hostFor('iwone')).send({ exchangeToken: token });
      expect(again.status).toBe(401);
      expect(code(again)).toBe('AUTH_EXCHANGE_TOKEN_INVALID');
    });

    it('keeps the scheme and port of the common sign-in address (local dev: http and a port)', async () => {
      const before = process.env.CENTRAL_APP_URL;
      process.env.CENTRAL_APP_URL = 'http://app.localtest.me:4201';
      try {
        const link = await call('POST', `${BASE}/${wsId}/login-token`, {}).expect(200);
        expect(link.body.url).toMatch(/^http:\/\/iwone\.localtest\.me:4201\/auth\/callback\?exchange=[a-f0-9]+$/);
      } finally {
        if (before === undefined) delete process.env.CENTRAL_APP_URL;
        else process.env.CENTRAL_APP_URL = before;
      }
    });

    // SEC86: a one-time token sent many times at the same moment must open one session only.
    it('a token sent 10 times at once opens exactly one session', async () => {
      const link = await call('POST', `${BASE}/${wsId}/login-token`, {}).expect(200);
      const token = new URL(link.body.url).searchParams.get('exchange');
      const all = await Promise.all(
        Array.from({ length: 10 }, () => http().post('/api/v1/auth/exchange').set('Host', hostFor('iwone')).send({ exchangeToken: token })),
      );
      expect(all.filter((r) => r.status === 200)).toHaveLength(1);
      expect(all.filter((r) => r.status === 401)).toHaveLength(9);
    });

    it('a token for one workspace does not open another', async () => {
      const link = await call('POST', `${BASE}/${wsId}/login-token`, {}).expect(200);
      const token = new URL(link.body.url).searchParams.get('exchange');
      await http().post('/api/v1/auth/exchange').set('Host', hostFor('testco')).send({ exchangeToken: token }).expect(401);
    });

    it('an email that is not an admin there: 404 ADMIN_NOT_FOUND', async () => {
      await addMember('iwone', 'learner@iwone.test', 'Learner@12345', ['learner']);
      const res = await call('POST', `${BASE}/${wsId}/login-token`, { email: 'learner@iwone.test' }).expect(404);
      expect(code(res)).toBe('ADMIN_NOT_FOUND');
      await call('POST', `${BASE}/${wsId}/login-token`, { email: 'OWNER@iwone.test' }).expect(200);
    });

    // SEC83: "Open workspace" from the portal must not sign the owner in to a login whose email a
    // workspace admin set (it may be a co-admin who took the owner's address).
    it('an admin whose email is not proven: refused (409 ADMIN_EMAIL_UNPROVEN)', async () => {
      const co = emailHash('coadmin@iwone.test');
      await addMember('iwone', 'coadmin@iwone.test', 'CoAdmin@12345', ['tenant_admin']);
      await ds.query(`UPDATE public.identities SET email_unproven = true WHERE email_hash = $1`, [co]);
      try {
        const res = await call('POST', `${BASE}/${wsId}/login-token`, { email: 'coadmin@iwone.test' }).expect(409);
        expect(code(res)).toBe('ADMIN_EMAIL_UNPROVEN');
        await call('POST', `${BASE}/${wsId}/login-token`, { email: 'owner@iwone.test' }).expect(200);
      } finally {
        // The usage counts below expect this workspace's members as they were.
        await ds.query(`DELETE FROM public.user_directory WHERE email_hash = $1`, [co]);
        await ds.query(`DELETE FROM tenant_iwone.user_roles WHERE user_id IN (SELECT id FROM tenant_iwone.users WHERE email_hash = $1)`, [co]);
        await ds.query(`DELETE FROM tenant_iwone.users WHERE email_hash = $1`, [co]);
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('usage', () => {
    it('counts match after adding a user and course content', async () => {
      const before = (await call('GET', `${BASE}/${wsId}/usage`).expect(200)).body;
      expect(before).toMatchObject({ workspaceId: wsId, status: 'trial', users: { used: 2, max: 5 }, storage: { usedBytes: 0, maxBytes: 1024 ** 3 } });

      await addMember('iwone', 'second@iwone.test', 'Second@12345', ['learner']);
      await ds.query(
        `INSERT INTO tenant_iwone.courses (title, slug, short_description, storage_bytes, owner_id, created_by)
         SELECT 'C', 'c-usage', 'x', 5000, id, id FROM tenant_iwone.users ORDER BY created_at LIMIT 1`,
      );
      const after = (await call('GET', `${BASE}/${wsId}/usage`).expect(200)).body;
      expect(after.users.used).toBe(3);
      expect(after.storage.usedBytes).toBe(5000);
    });
  });

  // ---------------------------------------------------------------------------
  describe('status and limits', () => {
    it('a status change applies at once, and is audited as the internal key', async () => {
      await http().post('/api/v1/auth/login').set('Host', hostFor('iwone')).send({ email: 'learner@iwone.test', password: 'Learner@12345' }).expect(200);

      const res = await call('POST', `${BASE}/${wsId}/status`, { status: 'paused', reason: 'trial_ended' }).expect(200);
      expect(res.body).toEqual({ id: wsId, status: 'paused' });
      const blocked = await http().post('/api/v1/auth/login').set('Host', hostFor('iwone')).send({ email: 'learner@iwone.test', password: 'Learner@12345' });
      expect(blocked.status).toBe(403);
      expect(code(blocked)).toBe('TENANT_PAUSED');

      await call('POST', `${BASE}/${wsId}/status`, { status: 'active' }).expect(200);
      await http().post('/api/v1/auth/login').set('Host', hostFor('iwone')).send({ email: 'learner@iwone.test', password: 'Learner@12345' }).expect(200);

      const [audit] = await ds.query(
        `SELECT details FROM public.platform_audit_logs WHERE action = 'tenant.status_changed' AND entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [wsId],
      );
      expect(audit.details).toMatchObject({ to: 'active', by: 'internal:mk-test-1' });
    });

    it('an unknown status is refused', async () => {
      await call('POST', `${BASE}/${wsId}/status`, { status: 'deleted' }).expect(400);
    });

    it('a lower user limit blocks the next invite at once', async () => {
      const res = await call('POST', `${BASE}/${wsId}/limits`, { maxUsers: 3 }).expect(200);
      expect(res.body).toMatchObject({ maxUsers: 3, storageGb: 1 });
      const cookie = await adminCookie('iwone', wsId);
      const invite = await http()
        .post('/api/v1/users')
        .set('Host', hostFor('iwone'))
        .set('Cookie', cookie)
        .send({ email: 'fourth@iwone.test', name: 'Fourth', roles: ['learner'] });
      expect(invite.status).toBe(409);
      expect(code(invite)).toBe('USER_LIMIT_REACHED');
      await call('POST', `${BASE}/${wsId}/limits`, { maxUsers: null }).expect(200);
    });

    it('unknown workspace: 404', async () => {
      const res = await call('POST', `${BASE}/00000000-0000-4000-8000-000000000000/status`, { status: 'active' }).expect(404);
      expect(code(res)).toBe('TENANT_NOT_FOUND');
    });
  });

  // ---------------------------------------------------------------------------
  describe('delete and purge (Q1 a)', () => {
    let purge: WorkspacePurgeService;
    let removeChecked: jest.SpyInstance;
    let removeFolder: jest.SpyInstance;

    beforeAll(() => {
      purge = app.get(WorkspacePurgeService);
      const storage = (purge as unknown as { storage: { removeChecked: () => Promise<boolean>; removeFolder: () => Promise<boolean> } }).storage;
      removeChecked = jest.spyOn(storage, 'removeChecked').mockResolvedValue(true);
      removeFolder = jest.spyOn(storage, 'removeFolder').mockResolvedValue(true);
    });

    it('delete blocks the workspace at once and keeps the name taken; a second call changes nothing', async () => {
      const first = await call('DELETE', `${BASE}/${wsId}`).expect(200);
      expect(first.body.status).toBe('deleted');
      const purgeAfter = new Date(first.body.purgeAfter).getTime();
      expect(purgeAfter).toBeGreaterThan(Date.now() + 6.9 * DAY);
      expect(purgeAfter).toBeLessThan(Date.now() + 7.1 * DAY);

      const second = await call('DELETE', `${BASE}/${wsId}`).expect(200);
      expect(second.body.purgeAfter).toBe(first.body.purgeAfter);

      const login = await http().post('/api/v1/auth/login').set('Host', hostFor('iwone')).send({ email: 'learner@iwone.test', password: 'Learner@12345' });
      expect(login.status).toBeGreaterThanOrEqual(400);
      expect((await call('GET', `${BASE}/name-check?name=iwone`).expect(200)).body.code).toBe('TAKEN');
      await call('GET', `${BASE}/${wsId}/usage`).expect(404);
      await call('POST', `${BASE}/${wsId}/status`, { status: 'active' }).expect(404);
      await call('POST', `${BASE}/${wsId}/login-token`, {}).expect(404);
    });

    it('nothing is purged before its 7 days', async () => {
      const results = await purge.purgeDue();
      expect(results.find((r) => r.id === wsId)).toBeUndefined();
      expect((await tenantRow(wsId)).purged_at).toBeNull();
    });

    it('a file that cannot be removed keeps the data for the next run', async () => {
      await ds.query(`UPDATE tenant_iwone.tenant_settings SET logo_storage_key = 'branding/tenant_iwone/logo.png'`);
      await ds.query(`UPDATE public.tenants SET purge_after = now() - interval '1 minute' WHERE id = $1`, [wsId]);
      removeFolder.mockResolvedValueOnce(false);
      const results = await purge.purgeDue();
      expect(results.find((r) => r.id === wsId)).toMatchObject({ purged: false, failed: 1 });
      expect((await ds.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = 'tenant_iwone'`)).length).toBe(1);
    });

    it('when due: files removed, schema dropped, links cleared, name free again', async () => {
      removeChecked.mockClear();
      const results = await purge.purgeDue();
      expect(results.find((r) => r.id === wsId)).toMatchObject({ purged: true, failed: 0 });
      expect(removeChecked).toHaveBeenCalledWith('branding/tenant_iwone/logo.png');
      expect(removeFolder).toHaveBeenCalledWith(`t/${wsId}`);

      expect((await ds.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = 'tenant_iwone'`)).length).toBe(0);
      expect((await ds.query(`SELECT count(*)::int n FROM public.user_directory WHERE tenant_id = $1`, [wsId]))[0].n).toBe(0);
      const t = await tenantRow(wsId);
      expect(t.purged_at).not.toBeNull();
      expect(t.deleted_name).toBe('iwone');
      expect(t.subdomain).toMatch(/^x_[a-f0-9]{32}$/);
      expect((await call('GET', `${BASE}/name-check?name=iwone`).expect(200)).body.ok).toBe(true);
      // Already purged: a later run leaves it alone, and delete still answers.
      expect((await purge.purgeDue()).find((r) => r.id === wsId)).toBeUndefined();
      await call('DELETE', `${BASE}/${wsId}`).expect(200);
    });
  });

  // ---------------------------------------------------------------------------
  describe('first admin password (DEC-11 rule 3, BP-3.5)', () => {
    it('a new login gets the portal password; an existing login keeps its own', async () => {
      const hash = await bcrypt.hash('Portal@12345', 10);
      await call('POST', BASE, trialBody({ orderId: 'ord-pw-1', name: 'iwpw', admin: { email: 'newowner@iwpw.test', name: 'New Owner', passwordHash: hash } })).expect(201);
      await http().post('/api/v1/auth/login').set('Host', hostFor('iwpw')).send({ email: 'newowner@iwpw.test', password: 'Portal@12345' }).expect(200);

      // A login of its own that already exists (not one other suites rely on).
      await app.get(IdentityService).findOrCreate(ds.manager, 'existing@iwpw.test', await bcrypt.hash('Existing@12345', 10));
      await call('POST', BASE, trialBody({ orderId: 'ord-pw-2', name: 'iwpwtwo', admin: { email: 'existing@iwpw.test', name: 'Existing', passwordHash: hash } })).expect(201);
      await http().post('/api/v1/auth/login').set('Host', hostFor('iwpwtwo')).send({ email: 'existing@iwpw.test', password: 'Existing@12345' }).expect(200);
      await http().post('/api/v1/auth/login').set('Host', hostFor('iwpwtwo')).send({ email: 'existing@iwpw.test', password: 'Portal@12345' }).expect(401);
    });

    it('something that is not a bcrypt hash is refused', async () => {
      await call('POST', BASE, trialBody({ orderId: 'ord-pw-3', name: 'iwpwbad', admin: { email: 'x@iwpw.test', name: 'X', passwordHash: 'plain-text' } })).expect(400);
    });
  });

  // ---------------------------------------------------------------------------
  it('every route refuses an unsigned call', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const routes: Array<[string, string]> = [
      ['get', `${BASE}/name-check?name=abc`],
      ['post', BASE],
      ['post', `${BASE}/${id}/status`],
      ['post', `${BASE}/${id}/limits`],
      ['delete', `${BASE}/${id}`],
      ['get', `${BASE}/${id}/usage`],
      ['post', `${BASE}/${id}/login-token`],
    ];
    for (const [verb, path] of routes) {
      const res = await (http() as unknown as Record<string, (p: string) => request.Test>)[verb](path).set('Host', API);
      expect(res.status).toBe(401);
      expect(code(res)).toBe('INTERNAL_AUTH_FAILED');
    }
  });
});
