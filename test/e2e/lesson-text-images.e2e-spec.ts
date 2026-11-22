// test/e2e/lesson-text-images.e2e-spec.ts
//
// LF40 (user 2026-11-07, A): images in text lessons. The admin uploads an image for the
// lesson; it is stored like other lesson files and counted in storage. On save the API keeps
// only this lesson's own uploaded images (stored as a stable address) and drops every other
// image (data:, other sites, another lesson's upload). On open, admin and learner get a link
// that works (a fresh signed link when the CDN is set up).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

describe('Images in text lessons (LF40)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'textimages';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@textimages.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let cookie = '';
  let moduleId = '';

  const http = () => request(app.getHttpServer());
  const as = (c: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', c),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', c).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', c).send(body),
    upload: (url: string, buf: Buffer, name: string) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', c).attach('file', buf, name),
  });
  const signIn = async (email: string, password: string) =>
    cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]);
  const textLesson = async (title: string) =>
    (await as(cookie).post(`/api/v1/admin/modules/${moduleId}/lessons`, { title, content_type: 'text' }).expect(201)).body.id as string;
  const imgSrcs = (html: string) => [...html.matchAll(/<img[^>]*\ssrc="([^"]*)"/g)].map((x) => x[1].replace(/&amp;/g, '&'));

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Text Images Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = await signIn(ADMIN.email, ADMIN.password);
    const course = (await as(cookie).post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Images', short_description: 'x' }).expect(201)).body;
    moduleId = (await as(cookie).post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('I-01 an uploaded image is kept on save, comes back on open, and counts in storage', async () => {
    const id = await textLesson('With image');
    const up = await as(cookie).upload(`/api/v1/admin/lessons/${id}/text/images`, PNG, 'pic.png').expect(201);
    const url: string = up.body.url;
    expect(url).toBeTruthy();

    await as(cookie).patch(`/api/v1/admin/lessons/${id}/text`, { content_html: `<p>Before</p><p><img src="${url}" alt="Pic"></p>` }).expect(200);
    const srcs = imgSrcs((await as(cookie).get(`/api/v1/admin/lessons/${id}/text`).expect(200)).body.content_html);
    expect(srcs).toHaveLength(1);
    // The link served on open must point at the stored file.
    const rows = await ds.query(`SELECT storage_key FROM "${SCHEMA}".lesson_text_images WHERE lesson_id = $1`, [id]);
    expect(rows).toHaveLength(1);
    expect(srcs[0]).toContain(String(rows[0].storage_key).split('/').pop());

    const [l] = await ds.query(`SELECT storage_bytes FROM "${SCHEMA}".lessons WHERE id = $1`, [id]);
    expect(Number(l.storage_bytes)).toBeGreaterThanOrEqual(PNG.length);
  });

  it('I-02 data:, outside and another lesson\'s images are dropped on save; the text stays', async () => {
    const mine = await textLesson('Mine');
    const other = await textLesson('Other');
    const otherUrl: string = (await as(cookie).upload(`/api/v1/admin/lessons/${other}/text/images`, PNG, 'o.png').expect(201)).body.url;
    const html =
      `<p>Keep me</p><img src="data:image/png;base64,${PNG.toString('base64')}">` +
      `<img src="https://evil.example.com/x.png"><img src="${otherUrl}">`;
    await as(cookie).patch(`/api/v1/admin/lessons/${mine}/text`, { content_html: html }).expect(200);
    const saved = (await as(cookie).get(`/api/v1/admin/lessons/${mine}/text`).expect(200)).body.content_html;
    expect(saved).toContain('Keep me');
    expect(imgSrcs(saved)).toHaveLength(0);
  });

  it('I-03 a non-image file is refused', async () => {
    const id = await textLesson('Bad file');
    await as(cookie).upload(`/api/v1/admin/lessons/${id}/text/images`, Buffer.from('%PDF-1.4 not an image'), 'x.png').expect(400);
  });

  it('I-04 the learner sees the image in the lesson', async () => {
    const id = await textLesson('Learner view');
    const url: string = (await as(cookie).upload(`/api/v1/admin/lessons/${id}/text/images`, PNG, 'l.png').expect(201)).body.url;
    await as(cookie).patch(`/api/v1/admin/lessons/${id}/text`, { content_html: `<p>Look</p><img src="${url}">` }).expect(200);
    const email = 'learner@textimages.test';
    const learnerId = (await as(cookie).post('/api/v1/users', { email, name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    const [{ course_id }] = await ds.query(`SELECT course_id FROM "${SCHEMA}".lessons WHERE id = $1`, [id]);
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learnerId, course_id],
    );
    const learner = await signIn(email, PW);
    const content = (await as(learner).get(`/api/v1/learner/courses/${e.id}/lessons/${id}`).expect(200)).body.content;
    expect(imgSrcs(content.text.content_html)).toHaveLength(1);
  });
});
