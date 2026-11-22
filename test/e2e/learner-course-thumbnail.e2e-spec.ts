// test/e2e/learner-course-thumbnail.e2e-spec.ts
//
// LF50 (user 2026-11-09, 1a): the course's square thumbnail is used in the learner's small
// square tiles (Home "Due soon" / "Recently enrolled", the course page on phones). So the
// learner API sends thumbnail_url next to cover_image_url; null when none was uploaded.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Learner API sends the square thumbnail (LF50)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'thumbtile';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@thumbtile.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  const SQUARE = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';
  const SAVED = /^data:image\/webp;base64,/; // the square is saved as WebP (LF67)
  let learnerId = '';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  let learner: ReturnType<typeof client>;

  const enrolIn = async (title: string, thumbnail: string | null) => {
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body;
    if (thumbnail) await admin.patch(`/api/v1/admin/courses/${course.id}`, { thumbnail_url: thumbnail }).expect(200);
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learnerId, course.id],
    );
    return e.id as string;
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Thumb Tile Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    learnerId = (await admin.post('/api/v1/users', { email: 'learner@thumbtile.test', name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    learner = await signIn('learner@thumbtile.test', PW);
  });

  afterAll(async () => {
    await app.close();
  });

  it('TT-01 Home sends thumbnail_url for each course (null when none)', async () => {
    const withThumb = await enrolIn('With square', SQUARE);
    const without = await enrolIn('Without square', null);
    const home = (await learner.get('/api/v1/learner/home').expect(200)).body;
    const find = (id: string) => home.recently_enrolled.find((r: { enrolment_id: string }) => r.enrolment_id === id).course;
    expect(find(withThumb).thumbnail_url).toMatch(SAVED); // saved as WebP (LF67)
    expect(find(without)).toHaveProperty('thumbnail_url', null);
  });

  it('TT-02 the course page sends thumbnail_url', async () => {
    const id = await enrolIn('Course page square', SQUARE);
    const detail = (await learner.get(`/api/v1/learner/courses/${id}`).expect(200)).body;
    expect(detail.course.thumbnail_url).toMatch(SAVED);
  });
});
