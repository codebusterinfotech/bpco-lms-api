// test/e2e/lesson-media-length.e2e-spec.ts
//
// LF28 (user 2026-11-07, A): video and audio lessons show their real clip length everywhere.
// The learner course outline (sidebar) and the admin course tree send media_duration_seconds,
// read from the stored clip, so they match the lesson page. Other types have none (null).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Lesson media length in outlines (LF28)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'medialength';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@medialength.test', password: 'Admin@12345' };
  const PW = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Media Length Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('L-01 the learner outline and the admin tree send the real clip length for video and audio only', async () => {
    const admin = await signIn(ADMIN.email, ADMIN.password);
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Lengths', short_description: 'x' }).expect(201)).body;
    const mod = (await admin.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const lesson = async (type: string, title: string, estimate: number) => {
      const l = (await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title, content_type: type }).expect(201)).body;
      await admin.patch(`/api/v1/admin/lessons/${l.id}`, { estimated_duration_minutes: estimate }).expect(200);
      return l.id as string;
    };
    // Typed estimates as on DEV (1 and 2 min) differ from the real clips (22 s and 60 s).
    const videoId = await lesson('video', 'Video A', 1);
    const audioId = await lesson('audio', 'Audio', 2);
    const textId = await lesson('text', 'Read', 5);
    await ds.query(
      `INSERT INTO "${SCHEMA}".lesson_video (lesson_id, video_provider, video_provider_ref, file_size_bytes, duration_seconds, min_watch_percent)
       VALUES ($1, 'local', 'x.mp4', 1, 22, 90)`,
      [videoId],
    );
    await ds.query(
      `INSERT INTO "${SCHEMA}".lesson_audio (lesson_id, storage_key, file_name, file_size_bytes, file_format, duration_seconds, min_listen_percent)
       VALUES ($1, 'a.mp3', 'a.mp3', 1, 'mp3', 60, 85)`,
      [audioId],
    );

    const email = 'learner@medialength.test';
    const learnerId = (await admin.post('/api/v1/users', { email, name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learnerId, course.id],
    );
    const learner = await signIn(email, PW);

    type L = { id: string; media_duration_seconds: number | null };
    const outline = (await learner.get(`/api/v1/learner/courses/${e.id}`).expect(200)).body;
    const lessons: L[] = outline.modules.flatMap((m: { lessons: L[] }) => m.lessons);
    const byId = new Map(lessons.map((l) => [l.id, l]));
    expect(byId.get(videoId)!.media_duration_seconds).toBe(22);
    expect(byId.get(audioId)!.media_duration_seconds).toBe(60);
    expect(byId.get(textId)!.media_duration_seconds).toBeNull();

    const tree = (await admin.get(`/api/v1/admin/courses/${course.id}/tree`).expect(200)).body;
    const adminLessons: L[] = tree.modules.flatMap((m: { lessons: L[] }) => m.lessons);
    const aById = new Map(adminLessons.map((l) => [l.id, l]));
    expect(aById.get(videoId)!.media_duration_seconds).toBe(22);
    expect(aById.get(audioId)!.media_duration_seconds).toBe(60);
    expect(aById.get(textId)!.media_duration_seconds).toBeNull();
  });
});
