// test/e2e/internal-auth.e2e-spec.ts
//
// BP-2.1 / DEC-15: signed internal calls. Covers docs/design/BP-2.1-signed-internal-calls.md §7.
import { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp, hostFor } from './helpers';
import { signInternalRequest } from '../../src/common/internal-signing';
import { ExecutionContext } from '@nestjs/common';
import { InternalAuditService, InternalAuthGuard } from '../../src/modules/internal/internal-auth';

const KEY1 = { keyId: 'mk-test-1', secret: 'test-secret-one-0123456789abcdef' };
const KEY2 = { keyId: 'mk-test-2', secret: 'test-secret-two-0123456789abcdef' };
const HOST = 'api.localtest.me'; // the LMS API address (not a workspace)

describe('Signed internal calls (BP-2.1)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;

  const http = () => request(app.getHttpServer());
  /** A signed GET of /api/v1/internal/ping, with optional overrides. */
  const ping = (opts: { key?: typeof KEY1; path?: string; headers?: Record<string, string>; now?: number; requestId?: string; ip?: string } = {}) => {
    const path = opts.path ?? '/api/v1/internal/ping';
    const signed = signInternalRequest({ method: 'GET', path, ...(opts.key ?? KEY1), now: opts.now, requestId: opts.requestId });
    const r = http().get('/api/v1/internal/ping').set('Host', HOST).set('X-Forwarded-For', opts.ip ?? '10.20.0.1');
    for (const [k, v] of Object.entries({ ...signed, ...(opts.headers ?? {}) })) r.set(k, v);
    return r;
  };
  const lastLog = async () =>
    (await ds.query(`SELECT * FROM public.internal_call_logs ORDER BY id DESC LIMIT 1`))[0];
  // An accepted call is logged after its response, so its row can come late, even after the row of
  // the next refused call (SW7). Refusals are logged before the response: read the newest of those.
  const lastRefusal = async () =>
    (await ds.query(`SELECT * FROM public.internal_call_logs WHERE result <> 'ok' ORDER BY id DESC LIMIT 1`))[0];
  const refusedWith = async (res: request.Response, reason: string) => {
    expect(res.status).toBe(401);
    expect(res.body.code ?? res.body.error?.code).toBe('INTERNAL_AUTH_FAILED');
    expect(res.body.message).toBe('Not allowed.'); // no detail for the caller
    expect((await lastRefusal())?.result).toBe(reason);
  };

  beforeAll(async () => {
    process.env.INTERNAL_KEYS_FROM_MARKETING = `${KEY1.keyId}:${KEY1.secret},${KEY2.keyId}:${KEY2.secret}`;
    process.env.INTERNAL_ALLOWED_IPS = '';
    app = await createTestApp();
    ds = app.get(DataSource);
  });

  afterAll(async () => {
    delete process.env.INTERNAL_KEYS_FROM_MARKETING;
    delete process.env.INTERNAL_ALLOWED_IPS;
    await app.close();
  });

  it('a correctly signed call is accepted and logged', async () => {
    const res = await ping().expect(200);
    expect(res.body).toEqual({ ok: true, keyId: KEY1.keyId });
    let log = await lastLog(); // accepted calls are logged after the response: wait for the row (SW7)
    for (let i = 0; i < 100 && !log; i++) {
      await new Promise((r) => setTimeout(r, 50));
      log = await lastLog();
    }
    expect(log).toMatchObject({ direction: 'from_marketing', key_id: KEY1.keyId, method: 'GET', result: 'ok', status: 200 });
    expect(log.path).toBe('/api/v1/internal/ping');
  });

  it('both rotation keys work', async () => {
    expect((await ping({ key: KEY2 }).expect(200)).body.keyId).toBe(KEY2.keyId);
  });

  it('refused: no signature headers', async () => {
    await refusedWith(await http().get('/api/v1/internal/ping').set('Host', HOST), 'missing_headers');
  });

  it('refused: unknown key', async () => {
    await refusedWith(await ping({ key: { keyId: 'mk-old', secret: 'whatever-secret-0123456789' } }), 'unknown_key');
  });

  it('refused: wrong secret / tampered signature', async () => {
    await refusedWith(await ping({ key: { keyId: KEY1.keyId, secret: 'not-the-right-secret-0123' } }), 'bad_signature');
  });

  it('refused: signed for a different path', async () => {
    await refusedWith(await ping({ path: '/api/v1/internal/other' }), 'bad_signature');
  });

  it('refused: timestamp older or newer than 5 minutes', async () => {
    await refusedWith(await ping({ now: Date.now() - 6 * 60_000 }), 'stale_timestamp');
    await refusedWith(await ping({ now: Date.now() + 6 * 60_000 }), 'stale_timestamp');
  });

  it('refused: the same request replayed', async () => {
    const requestId = randomUUID();
    await ping({ requestId }).expect(200);
    await refusedWith(await ping({ requestId }), 'replayed');
  });

  it('refused: caller IP not on the allowlist (when one is set)', async () => {
    process.env.INTERNAL_ALLOWED_IPS = '62.72.31.26';
    try {
      await refusedWith(await ping({ ip: '10.20.0.9' }), 'ip_not_allowed');
      await ping({ ip: '62.72.31.26' }).expect(200);
    } finally {
      process.env.INTERNAL_ALLOWED_IPS = '';
    }
  });

  it('a changed body is caught (the signature covers the exact bytes)', async () => {
    // No internal POST route exists yet (BP-2.2), so run the guard directly on a request.
    const guard = app.get(InternalAuthGuard);
    const path = '/api/v1/internal/workspaces';
    const make = (sent: string, signedBody: string) => {
      const headers = signInternalRequest({ method: 'POST', path, body: signedBody, ...KEY1 });
      const req = { method: 'POST', originalUrl: path, ip: '10.20.0.1', headers, rawBody: Buffer.from(sent) };
      return { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
    };
    await expect(guard.canActivate(make('{"a":1}', '{"a":1}'))).resolves.toBe(true);
    await expect(guard.canActivate(make('{"a":2}', '{"a":1}'))).rejects.toMatchObject({ status: 401 });
    expect((await lastRefusal())?.result).toBe('bad_signature');
  });

  it('a workspace user session cannot use internal routes', async () => {
    const res = await http().get('/api/v1/internal/ping').set('Host', hostFor('testco')).set('Cookie', 'elevity_auth=abc');
    expect(res.status).toBe(401);
  });

  it('old log rows are removed after the retention period', async () => {
    await ds.query(
      `INSERT INTO public.internal_call_logs (direction, method, path, ip, result, status, created_at)
       VALUES ('from_marketing', 'GET', '/old', '1.1.1.1', 'ok', 200, now() - interval '91 days')`,
    );
    await app.get(InternalAuditService).cleanup();
    const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM public.internal_call_logs WHERE path = '/old'`);
    expect(n).toBe(0);
  });
});
