// test/e2e/preview-removed.e2e-spec.ts
//
// SEC89 (user a, 2026-11-26): the unused course preview links are removed. They lasted up to 4 h,
// were checked only by their signature (not the maker's access, the workspace status or the
// workspace) and showed quiz answer keys. No app used them. The real preview button
// (ID3) will use the admin's own sign-in, so every request is checked live.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Course preview links removed (SEC89)', () => {
  let app: NestExpressApplication;
  const SUB = 'sec89preview';
  const ADMIN = { email: 'admin@sec89preview.test', password: 'Admin@12345' };
  let cookie: string;
  let courseId: string;

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'SEC89 Preview Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = cookiesFrom(
      (await request(app.getHttpServer()).post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[],
    );
    const categoryId = await testCategoryId(app, SUB);
    courseId = (
      await request(app.getHttpServer())
        .post('/api/v1/admin/courses')
        .set('Host', hostFor(SUB))
        .set('Cookie', cookie)
        .send({ category_id: categoryId, title: 'Preview check', short_description: 'Short' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('P-01 a signed-in admin can no longer make a preview link, and the preview lesson address is gone', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/courses/${courseId}/preview-tokens`)
      .set('Host', hostFor(SUB))
      .set('Cookie', cookie)
      .send({})
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/courses/${courseId}/preview/lessons/00000000-0000-0000-0000-000000000000`)
      .set('Host', hostFor(SUB))
      .set('Authorization', 'Bearer not-a-token')
      .expect(404);
  });
});
