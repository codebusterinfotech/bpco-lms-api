// test/e2e/course-create-slug.e2e-spec.ts
//
// LF43 (user 2026-11-08): the admin can set the slug in the New course dialog. Create takes an
// optional slug with the same clean-up and "already in use" check as Settings, so what the admin
// sees is what is saved (no silent "-2"). Without a slug, it is still made from the title.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Course create with a chosen slug (LF43)', () => {
  let app: NestExpressApplication;
  const SUB = 'createslug';
  const ADMIN = { email: 'admin@createslug.test', password: 'Admin@12345' };
  let cookie: string;
  let categoryId: string; // LF82: every course needs one

  const create = (body: object) =>
    request(app.getHttpServer()).post('/api/v1/admin/courses').set('Host', hostFor(SUB)).set('Cookie', cookie).send({ category_id: categoryId, ...body });

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Create Slug Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = cookiesFrom(
      (await request(app.getHttpServer()).post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[],
    );
    categoryId = await testCategoryId(app, SUB);
  });

  afterAll(async () => {
    await app.close();
  });

  it('S-01 a chosen slug is cleaned and saved; a taken one is refused; none falls back to the title', async () => {
    const chosen = (await create({ title: 'Sales Onboarding', short_description: 'Short', slug: 'My Sales Start!' }).expect(201)).body;
    expect(chosen.slug).toBe('my-sales-start');

    const taken = await create({ title: 'Another course', short_description: 'Short', slug: 'my-sales-start' }).expect(409);
    expect(taken.body.code ?? taken.body.error?.code).toBe('slug_taken');

    const fromTitle = (await create({ title: 'Sales Onboarding', short_description: 'Short' }).expect(201)).body;
    expect(fromTitle.slug).toBe('sales-onboarding');
  });
});
