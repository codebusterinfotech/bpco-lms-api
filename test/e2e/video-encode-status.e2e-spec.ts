// test/e2e/video-encode-status.e2e-spec.ts
//
// LF36 (user 2026-11-08, option a): the video editor showed "0%" for minutes and nobody could
// tell a long Bunny queue from a failing status check, because the API answered "processing 0%"
// for both and logged nothing. The status now says what Bunny really reports, and a failed check
// is its own state and is written to the log. Bunny's answers are faked (no network).
import { Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { BunnyStreamService } from '../../src/common/services/bunny-stream.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const W = { sub: 'encodestatus', email: 'admin@encodestatus.test', password: 'Admin@12345' };

describe('Video encode status says what Bunny really reports (LF36)', () => {
  let app: NestExpressApplication;
  let cookie = '';
  /** What Bunny answers for the next status check; an Error means the call failed. */
  let next: { status: number; encodeProgress: number; length: number } | Error = { status: 4, encodeProgress: 100, length: 30 };

  const http = () => request(app.getHttpServer());
  const post = (url: string, body: object = {}) => http().post(url).set('Host', hostFor(W.sub)).set('Cookie', cookie).send(body);
  const get = (url: string) => http().get(url).set('Host', hostFor(W.sub)).set('Cookie', cookie);

  const videoLesson = async () => {
    const course = await post('/api/v1/admin/courses', { category_id: await testCategoryId(app, W.sub), title: `Encode ${randomUUID()}`, short_description: 'x' }).expect(201);
    const mod = await post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lessonId = (await post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Video', content_type: 'video' }).expect(201)).body.id as string;
    const videoId = (await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1000 }).expect(201)).body.video_id as string;
    await post(`/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id: videoId, size_bytes: 1000 }).expect(201);
    return { lessonId, videoId };
  };
  const status = async (lessonId: string) => (await get(`/api/v1/admin/lessons/${lessonId}/video/encode-status`).expect(200)).body;

  beforeAll(async () => {
    jest.spyOn(BunnyStreamService.prototype, 'configured', 'get').mockReturnValue(true);
    jest.spyOn(BunnyStreamService.prototype, 'createVideo').mockImplementation(async () => randomUUID());
    jest.spyOn(BunnyStreamService.prototype, 'getStatus').mockImplementation(async () => {
      if (next instanceof Error) throw next;
      return next;
    });
    jest.spyOn(BunnyStreamService.prototype, 'videoSizes').mockImplementation(async () => ({ original: 0, total: 0, ready: false }));
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: W.sub,
      name: 'Encode Status Co',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: W.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(W.password, 10),
    });
    cookie = cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(W.sub)).send({ email: W.email, password: W.password }).expect(200)).headers['set-cookie'] as unknown as string[]);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('ES-01 waiting in Bunny\'s queue (status 0 or 1) is "queued", not "processing 0%"', async () => {
    const v = await videoLesson();
    for (const s of [0, 1]) {
      next = { status: s, encodeProgress: 0, length: 0 };
      expect(await status(v.lessonId)).toEqual({ encoding: true, progress: 0, state: 'queued' });
    }
  });

  it('ES-02 transcoding passes on the real percent', async () => {
    const v = await videoLesson();
    next = { status: 3, encodeProgress: 40, length: 0 };
    expect(await status(v.lessonId)).toEqual({ encoding: true, progress: 40, state: 'processing' });
  });

  it('ES-03 a failed check is "check_failed" and is written to the log with the video ID', async () => {
    const v = await videoLesson();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    next = new Error('Bunny Stream getStatus failed with status 401');
    expect(await status(v.lessonId)).toEqual({ encoding: true, progress: 0, state: 'check_failed' });
    const logged = warn.mock.calls.map((c) => String(c[0]));
    expect(logged.some((m) => m.includes(v.videoId) && m.includes('401'))).toBe(true);
    warn.mockRestore();
  });

  it('ES-04 finished is "ready" and a Bunny error is "error"', async () => {
    const v = await videoLesson();
    next = { status: 5, encodeProgress: 0, length: 0 };
    expect(await status(v.lessonId)).toEqual({ encoding: false, progress: 0, state: 'error' });
    next = { status: 4, encodeProgress: 100, length: 30 };
    expect(await status(v.lessonId)).toEqual({ encoding: false, progress: 100, state: 'ready' });
  });
});
