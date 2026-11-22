// test/e2e/helpers.ts
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { signInternalRequest } from '../../src/common/internal-signing';

/** Boots the real AppModule with the production HTTP setup (no listen()). */
export async function createTestApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: true,
    rawBody: true, // as in main.ts (signed internal calls, BP-2.1)
    logger: ['error', 'warn'],
  });
  configureApp(app);
  await app.init();
  return app;
}

/** Host header for a tenant, the way nginx passes it in production. */
export const hostFor = (subdomain: string): string => `${subdomain}.localtest.me`;

/**
 * LF82: a course needs a category. Returns the id of the workspace's shared test category,
 * creating it the first time (safe to call many times and from parallel specs).
 */
export async function testCategoryId(app: NestExpressApplication, subdomain: string): Promise<string> {
  const ds = app.get(DataSource);
  const [row] = await ds.query(
    `INSERT INTO "tenant_${subdomain}".course_categories (name) VALUES ('Test category')
     ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
  );
  return row.id as string;
}

/** Extracts "name=value" pairs from a supertest response for reuse as a Cookie header. */
export function cookiesFrom(setCookie: string[] | string | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

/**
 * The Google round trip as the browser does it since BP-2.4 (DEC-26): start on
 * app. (Host localhost = no workspace), Google returns to app. with the code.
 * The caller fakes Google with a spy on GoogleAuthService exchangeCode.
 * Returns the callback response: a 302 into the workspace (/auth/callback?
 * exchange=), to the picker on app. (/login?picker=), or to /login?error=.
 */
export async function googleRoundTrip(
  app: NestExpressApplication,
  query: { from?: string; keep?: '0' | '1'; to?: 'admin' } = {},
): Promise<request.Response> {
  process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-client';
  process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || 'test-secret';
  const start = await request(app.getHttpServer())
    .get('/api/v1/auth/google/initiate')
    .query(query)
    .set('Host', 'localhost')
    .expect(302);
  const state = new URL(start.headers.location).searchParams.get('state');
  if (!state) throw new Error(`Google start did not reach Google: ${start.headers.location}`);
  return request(app.getHttpServer())
    .get('/api/v1/auth/google/callback')
    .query({ code: 'abc', state })
    .set('Host', 'localhost')
    .set('Cookie', cookiesFrom(start.headers['set-cookie'] as unknown as string[]))
    .expect(302);
}

/** Redeems the one-time token from a Google return on its workspace (POST /auth/exchange). */
export function exchangeFrom(app: NestExpressApplication, location: string): request.Test {
  const url = new URL(location);
  const sub = url.hostname.split('.')[0];
  return request(app.getHttpServer())
    .post('/api/v1/auth/exchange')
    .set('Host', hostFor(sub))
    .set('X-Client-Platform', 'web')
    .send({ exchangeToken: url.searchParams.get('exchange') });
}

/** Test key for the signed internal API (BP-2.1). Call in beforeAll, before createTestApp. */
export const INTERNAL_TEST_KEY = { keyId: 'mk-e2e-test', secret: 'test-internal-secret-0123456789ab' };
export function useInternalTestKey(): void {
  process.env.INTERNAL_KEYS_FROM_MARKETING = `${INTERNAL_TEST_KEY.keyId}:${INTERNAL_TEST_KEY.secret}`;
  process.env.INTERNAL_ALLOWED_IPS = '';
}

/** A signed call to /api/v1/internal/*, the way the marketing API makes it. */
export function signedInternal(app: NestExpressApplication, method: 'GET' | 'POST' | 'DELETE', path: string, body?: object): request.Test {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const r = request(app.getHttpServer())[method.toLowerCase() as 'get' | 'post' | 'delete'](path).set('Host', 'api.localtest.me');
  for (const [k, v] of Object.entries(signInternalRequest({ method, path, body: raw, ...INTERNAL_TEST_KEY }))) r.set(k, v);
  if (raw) r.set('Content-Type', 'application/json').send(raw);
  return r;
}
