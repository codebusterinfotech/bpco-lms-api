// src/modules/health/health.controller.spec.ts
import { Logger } from '@nestjs/common';
import { CHECK_TIMEOUT_MS, HealthController } from './health.controller';

type Fail = 'error' | 'hang' | null;

function controller(dbFail: Fail = null, redisFail: Fail = null) {
  const outcome = (fail: Fail, ok: unknown) =>
    fail === 'error'
      ? Promise.reject(new Error('connection refused'))
      : fail === 'hang'
        ? new Promise(() => undefined)
        : Promise.resolve(ok);
  const ds = { query: jest.fn(() => outcome(dbFail, [{ '?column?': 1 }])) };
  const redis = { ping: jest.fn(() => outcome(redisFail, 'PONG')) };
  return new HealthController(ds as never, redis as never);
}

function call(c: HealthController, accept: 'json' | 'html' = 'json') {
  const res = {
    code: 0,
    body: undefined as unknown,
    html: '',
    status(code: number) { this.code = code; return this; },
    type() { return this; },
    json(b: unknown) { this.body = b; return this; },
    send(h: string) { this.html = h; return this; },
  };
  const req = { accepts: () => accept };
  return { res, done: c.health(req as never, res as never) };
}

describe('HealthController (BP-8.5)', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('HC-01 all OK → 200, db ok, redis ok', async () => {
    const { res, done } = call(controller());
    await done;
    expect(res.code).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'ok', redis: 'ok' });
  });

  it('HC-02 DB query fails → 503, db down, redis ok', async () => {
    const { res, done } = call(controller('error', null));
    await done;
    expect(res.code).toBe(503);
    expect(res.body).toMatchObject({ status: 'down', db: 'down', redis: 'ok' });
  });

  it('HC-03 Redis ping fails → 503, db ok, redis down', async () => {
    const { res, done } = call(controller(null, 'error'));
    await done;
    expect(res.code).toBe(503);
    expect(res.body).toMatchObject({ status: 'down', db: 'ok', redis: 'down' });
  });

  it('HC-04 both fail → 503, both down', async () => {
    const { res, done } = call(controller('error', 'error'));
    await done;
    expect(res.code).toBe(503);
    expect(res.body).toMatchObject({ status: 'down', db: 'down', redis: 'down' });
  });

  it('HC-05 Redis never answers → 503 redis down at the time limit', async () => {
    jest.useFakeTimers();
    try {
      const { res, done } = call(controller(null, 'hang'));
      await jest.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
      await done;
      expect(res.code).toBe(503);
      expect(res.body).toMatchObject({ status: 'down', db: 'ok', redis: 'down' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('HC-06 browser page shows the Down row and red pill, never the error text', async () => {
    const { res, done } = call(controller(null, 'error'), 'html');
    await done;
    expect(res.code).toBe(503);
    expect(res.html).toContain('Service has a problem');
    expect(res.html).toContain('class="status down"');
    expect(res.html).toMatch(/Redis<\/span><span class="v"><span class="bad">Down/);
    expect(res.html).toMatch(/Database<\/span><span class="v"><span class="ok">OK/);
    expect(res.html).not.toContain('connection refused');
  });
});
