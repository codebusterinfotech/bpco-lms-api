// test/e2e/helpers.ts
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';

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

/** Extracts "name=value" pairs from a supertest response for reuse as a Cookie header. */
export function cookiesFrom(setCookie: string[] | string | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}
