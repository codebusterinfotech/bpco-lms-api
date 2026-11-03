// test/e2e/health.e2e-spec.ts
//
// Health check tests the real database and Redis (BP-8.5, GL-42).
import request from 'supertest';
import { NestExpressApplication } from '@nestjs/platform-express';
import { createTestApp, hostFor } from './helpers';

describe('Health check (BP-8.5)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('HC-07 central address → 200 with db ok and redis ok', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('Host', hostFor('lmsapi'))
      .set('Accept', 'application/json')
      .expect(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'ok', redis: 'ok', workspace: false });
  });
});
