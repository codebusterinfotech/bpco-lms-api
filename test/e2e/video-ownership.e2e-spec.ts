// test/e2e/video-ownership.e2e-spec.ts
//
// SEC43: every workspace's videos live in one Bunny library, so finalize must not save
// a video ID it did not make for this lesson. Bunny is faked: getTitle answers what the
// real library would hold. Written as the attack: another workspace's video ID.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { BunnyStreamService } from '../../src/common/services/bunny-stream.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('A video is saved only on the lesson it was uploaded to (SEC43)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'videoowner';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@videoowner.test', password: 'Admin@12345' };
  /** What the faked library holds: video ID -> title. */
  const library = new Map<string, string>();

  const http = () => request(app.getHttpServer());
  let cookie = '';
  const post = (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);

  const videoLesson = async () => {
    const course = await post('/api/v1/admin/courses', { title: `Videos ${randomUUID()}`, short_description: 'x' }).expect(201);
    const mod = await post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lesson = await post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Video', content_type: 'video' }).expect(201);
    return lesson.body.id as string;
  };
  const savedRef = async (lessonId: string) =>
    (await ds.query(`SELECT video_provider_ref FROM "${SCHEMA}".lesson_video WHERE lesson_id = $1`, [lessonId]))[0]?.video_provider_ref ?? '';

  beforeAll(async () => {
    jest.spyOn(BunnyStreamService.prototype, 'configured', 'get').mockReturnValue(true);
    jest.spyOn(BunnyStreamService.prototype, 'getTitle').mockImplementation(async (id: string) => library.get(id) ?? null);
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Video Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[]);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('V-01 another workspace\'s video ID is refused and nothing is saved', async () => {
    const lessonId = await videoLesson();
    const theirs = randomUUID();
    library.set(theirs, `Lesson ${randomUUID()}`); // made by a lesson somewhere else
    const res = await post(`/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id: theirs, size_bytes: 1000 }).expect(422);
    expect(res.body.code ?? res.body.error?.code).toBe('video_not_for_lesson');
    expect(await savedRef(lessonId)).not.toContain(theirs);
  });

  it('V-02 an unknown or malformed video ID is refused', async () => {
    const lessonId = await videoLesson();
    for (const video_id of [randomUUID(), '../../videos', '', 42]) {
      const res = await post(`/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id, size_bytes: 1000 }).expect(422);
      expect(res.body.code ?? res.body.error?.code).toBe('video_not_for_lesson');
    }
    expect(await savedRef(lessonId)).toBe('');
  });

  it('V-03 the video made for this lesson is saved', async () => {
    const lessonId = await videoLesson();
    const mine = randomUUID();
    library.set(mine, `Lesson ${lessonId}`);
    await post(`/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id: mine, size_bytes: 1000 }).expect(201);
    expect(await savedRef(lessonId)).toContain(mine);
  });
});
