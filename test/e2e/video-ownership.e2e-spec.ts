// test/e2e/video-ownership.e2e-spec.ts
//
// SEC43: every workspace's videos live in one Bunny library, so finalize must save only a
// video that this workspace's upload ticket created for that lesson. The real flow runs:
// tus-ticket, then finalize; only Bunny's "create video" call is faked (no network).
// Written as the attack: a video ID from another lesson or another workspace.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { BunnyStreamService } from '../../src/common/services/bunny-stream.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const A = { sub: 'videoowner', email: 'admin@videoowner.test' };
const B = { sub: 'videoother', email: 'admin@videoother.test' };
const PASSWORD = 'Admin@12345';

describe('A video is saved only on the lesson it was uploaded to (SEC43)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const cookies: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const post = (w: typeof A, url: string, body: object = {}) =>
    http().post(url).set('Host', hostFor(w.sub)).set('Cookie', cookies[w.sub]).send(body);

  const videoLesson = async (w: typeof A) => {
    const course = await post(w, '/api/v1/admin/courses', { category_id: await testCategoryId(app, w.sub), title: `Videos ${randomUUID()}`, short_description: 'x' }).expect(201);
    const mod = await post(w, `/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lesson = await post(w, `/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Video', content_type: 'video' }).expect(201);
    return lesson.body.id as string;
  };
  const ticket = async (w: typeof A, lessonId: string) =>
    (await post(w, `/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1000 }).expect(201)).body.video_id as string;
  const finalize = (w: typeof A, lessonId: string, video_id: unknown) =>
    post(w, `/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id, size_bytes: 1000 });
  const savedRef = async (w: typeof A, lessonId: string) =>
    (await ds.query(`SELECT video_provider_ref FROM "tenant_${w.sub}".lesson_video WHERE lesson_id = $1`, [lessonId]))[0]?.video_provider_ref ?? '';
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;

  beforeAll(async () => {
    jest.spyOn(BunnyStreamService.prototype, 'configured', 'get').mockReturnValue(true);
    jest.spyOn(BunnyStreamService.prototype, 'createVideo').mockImplementation(async () => randomUUID());
    app = await createTestApp();
    ds = app.get(DataSource);
    for (const w of [A, B]) {
      await app.get(TenantProvisioningService).provision({
        subdomain: w.sub,
        name: `${w.sub} Corp`,
        kind: 'paid',
        authMode: 'both',
        firstAdminEmail: w.email,
        firstAdminName: 'Admin',
        firstAdminPasswordHash: await bcrypt.hash(PASSWORD, 10),
      });
      const login = await http().post('/api/v1/auth/login').set('Host', hostFor(w.sub)).send({ email: w.email, password: PASSWORD }).expect(200);
      cookies[w.sub] = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
    }
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('V-01 the video uploaded for this lesson is saved, and sending it again is harmless', async () => {
    const lessonId = await videoLesson(A);
    const mine = await ticket(A, lessonId);
    await finalize(A, lessonId, mine).expect(201);
    await finalize(A, lessonId, mine).expect(201);
    expect(await savedRef(A, lessonId)).toContain(mine);
  });

  it("V-02 another workspace's video is refused and nothing is saved", async () => {
    const theirs = await ticket(B, await videoLesson(B));
    const lessonId = await videoLesson(A);
    const res = await finalize(A, lessonId, theirs).expect(422);
    expect(code(res)).toBe('video_not_for_lesson');
    expect(await savedRef(A, lessonId)).toBe('');
  });

  it("V-03 another lesson's video in the same workspace is refused", async () => {
    const other = await ticket(A, await videoLesson(A));
    const lessonId = await videoLesson(A);
    expect(code(await finalize(A, lessonId, other).expect(422))).toBe('video_not_for_lesson');
  });

  it('V-04 an unknown or malformed video ID is refused', async () => {
    const lessonId = await videoLesson(A);
    expect(code(await finalize(A, lessonId, randomUUID()).expect(422))).toBe('video_not_for_lesson');
    // OP140 (2026-11-27, user a): an id that is not a video id is refused by the validation class first.
    for (const video_id of ['../../videos', '', 42, null, undefined]) {
      await finalize(A, lessonId, video_id).expect(400);
    }
    expect(await savedRef(A, lessonId)).toBe('');
  });
});
