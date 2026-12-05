// test/e2e/course-slug-op190.e2e-spec.ts
//
// OP190 (batch 5 answers 2026-12-05): deleting a course frees its slug. The deleted course's slug
// becomes "<old slug>-deleted-<first 8 characters of its id>" (the old part cut short so it fits in
// 150 characters), so a new course with the same title, or the same typed slug, gets the plain slug
// instead of "A record with these details already exists."
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Deleting a course frees its slug (OP190)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'slug190';
  const ADMIN = { email: 'admin@slug190.test', password: 'Admin@12345', name: 'Asha Admin' };

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  const slugOf = async (id: string) => (await ds.query(`SELECT slug FROM "tenant_${SUB}".courses WHERE id = $1`, [id]))[0].slug as string;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Slug Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    await app.close();
  });

  it('S-01 a new course with a deleted course\'s title, or its typed slug, gets the plain slug', async () => {
    const cat = await testCategoryId(app, SUB);
    const first = (await admin.post('/api/v1/admin/courses', { category_id: cat, title: 'Fire Safety Basics', short_description: 'x' }).expect(201)).body;
    expect(first.slug ?? (await slugOf(first.id))).toBe('fire-safety-basics');
    await admin.delete(`/api/v1/admin/courses/${first.id}?confirm=delete`).expect(204);
    expect(await slugOf(first.id)).toBe(`fire-safety-basics-deleted-${first.id.slice(0, 8)}`);

    const second = (await admin.post('/api/v1/admin/courses', { category_id: cat, title: 'Fire Safety Basics', short_description: 'x' }).expect(201)).body;
    expect(await slugOf(second.id)).toBe('fire-safety-basics');
    await admin.delete(`/api/v1/admin/courses/${second.id}?confirm=delete`).expect(204);
    const typed = (await admin.post('/api/v1/admin/courses', { category_id: cat, title: 'Another title', slug: 'fire-safety-basics', short_description: 'x' }).expect(201)).body;
    expect(await slugOf(typed.id)).toBe('fire-safety-basics');
  });

  it('S-02 a long slug is cut short so the freed slug fits in 150 characters', async () => {
    const long = 'a'.repeat(140);
    const c = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Long one', slug: long, short_description: 'x' }).expect(201)).body;
    await admin.delete(`/api/v1/admin/courses/${c.id}?confirm=delete`).expect(204);
    const freed = await slugOf(c.id);
    expect(freed.length).toBe(150);
    expect(freed).toBe(`${'a'.repeat(133)}-deleted-${c.id.slice(0, 8)}`);
  });
});
