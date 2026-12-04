// test/e2e/video-status.e2e-spec.ts
//
// LF71 (DEC-161, user choices 1a 2a 3a): the database keeps the real Bunny encode status.
// finalize saves 'processing'; a signed Bunny Stream webhook and a safety job save what
// Bunny reports; the open editor's encode-status check saves it too. A failed video blocks
// publishing, one still processing only warns. Bunny's answers and the team alert are faked
// (no network).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { createHmac, randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { BunnyStreamService } from '../../src/common/services/bunny-stream.service';
import { TeamAlertService } from '../../src/common/services/team-alert.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { VideoStatusService } from '../../src/modules/courses/services/video-status.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const W = { sub: 'videostatus', email: 'admin@videostatus.test', password: 'Admin@12345' };
const KEY = 'test-bunny-readonly-key';
const HOOK = '/api/v1/webhooks/bunny-stream';

describe('The real Bunny encode status is saved (LF71)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let cookie = '';
  /** What Bunny's video object says per video ID (status 4 = finished, 5 = error). */
  const bunny = new Map<string, { status: number; encodeProgress: number; length: number }>();
  let alerts: string[] = [];

  const http = () => request(app.getHttpServer());
  const post = (url: string, body: object = {}) => http().post(url).set('Host', hostFor(W.sub)).set('Cookie', cookie).send(body);
  const get = (url: string) => http().get(url).set('Host', hostFor(W.sub)).set('Cookie', cookie);

  /** A Bunny webhook call, signed the way Bunny signs it (HMAC-SHA256 of the raw body). */
  const hook = (body: object, opts: { key?: string; headers?: boolean } = {}) => {
    const raw = JSON.stringify(body);
    const r = http().post(HOOK).set('Host', 'app.localtest.me').set('Content-Type', 'application/json');
    if (opts.headers !== false) {
      r.set('X-BunnyStream-Signature-Version', 'v1')
        .set('X-BunnyStream-Signature-Algorithm', 'hmac-sha256')
        .set('X-BunnyStream-Signature', createHmac('sha256', opts.key ?? KEY).update(raw).digest('hex'));
    }
    return r.send(raw);
  };
  const event = (videoId: string, status: number, at: string) => ({
    IsLiveStreamWebhook: false,
    VideoLibraryId: 1,
    VideoGuid: videoId,
    Status: status,
    EventId: randomUUID(),
    Timestamp: at,
  });

  /** A course with one video lesson, uploaded and finalized. */
  const videoCourse = async () => {
    const course = await post('/api/v1/admin/courses', { category_id: await testCategoryId(app, W.sub), title: `Videos ${randomUUID()}`, short_description: 'x' }).expect(201);
    const mod = await post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lessonId = (await post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Video', content_type: 'video' }).expect(201)).body.id as string;
    const videoId = await upload(lessonId);
    return { courseId: course.body.id as string, lessonId, videoId };
  };
  const upload = async (lessonId: string) => {
    const videoId = (await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1000 }).expect(201)).body.video_id as string;
    await post(`/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id: videoId, size_bytes: 1000 }).expect(201);
    return videoId;
  };
  const status = async (lessonId: string) => {
    const [v] = await ds.query(`SELECT processing_status, processing_progress_pct, duration_seconds FROM "tenant_${W.sub}".lesson_video WHERE lesson_id = $1`, [lessonId]);
    return { status: v.processing_status as string, pct: Number(v.processing_progress_pct), length: v.duration_seconds as number | null };
  };
  const readiness = async (courseId: string) => (await get(`/api/v1/admin/courses/${courseId}/publish-readiness`).expect(200)).body;

  beforeAll(async () => {
    process.env.BUNNY_STREAM_WEBHOOK_KEY = KEY;
    jest.spyOn(BunnyStreamService.prototype, 'configured', 'get').mockReturnValue(true);
    jest.spyOn(BunnyStreamService.prototype, 'createVideo').mockImplementation(async () => randomUUID());
    jest.spyOn(BunnyStreamService.prototype, 'getStatus').mockImplementation(async (id: string) => bunny.get(id) ?? { status: 2, encodeProgress: 40, length: 0 });
    jest.spyOn(BunnyStreamService.prototype, 'videoSizes').mockImplementation(async () => ({ original: 0, total: 0, ready: false }));
    jest.spyOn(TeamAlertService.prototype, 'send').mockImplementation(async (title: string, message: string) => {
      alerts.push(`${title}: ${message}`);
    });
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: W.sub,
      name: 'Video Status Co',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: W.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(W.password, 10),
    });
    cookie = cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(W.sub)).send({ email: W.email, password: W.password }).expect(200)).headers['set-cookie'] as unknown as string[]);
  });

  beforeEach(() => {
    alerts = [];
  });

  afterAll(async () => {
    delete process.env.BUNNY_STREAM_WEBHOOK_KEY;
    jest.restoreAllMocks();
    await app.close();
  });

  it('VST-01 finalize saves "processing", not "ready"; publishing only warns while it encodes', async () => {
    const v = await videoCourse();
    expect((await status(v.lessonId)).status).toBe('processing');
    const r = await readiness(v.courseId);
    expect(r.blocking_issues.map((b: { code: string }) => b.code)).not.toContain('video_failed');
    expect(r.warnings.find((w: { code: string }) => w.code === 'videos_still_processing')?.message).toBe(
      '1 video is still processing. It usually finishes within a few minutes.',
    );
  });

  it('VST-02 a signed "Finished" webhook saves ready, with the length from Bunny', async () => {
    const v = await videoCourse();
    bunny.set(v.videoId, { status: 4, encodeProgress: 100, length: 42 });
    await hook(event(v.videoId, 3, '2026-11-11T10:00:00Z')).expect(200);
    expect(await status(v.lessonId)).toEqual({ status: 'ready', pct: 100, length: 42 });
    expect((await readiness(v.courseId)).warnings.map((w: { code: string }) => w.code)).not.toContain('videos_still_processing');
  });

  it('VST-03 a wrong or missing signature is refused (401) and changes nothing', async () => {
    const v = await videoCourse();
    await hook(event(v.videoId, 3, '2026-11-11T10:00:00Z'), { key: 'not-the-key' }).expect(401);
    await hook(event(v.videoId, 3, '2026-11-11T10:00:00Z'), { headers: false }).expect(401);
    expect((await status(v.lessonId)).status).toBe('processing');
  });

  it("VST-04 an unknown video (the shared DEV library's other project) gets 200 and is ignored", async () => {
    await hook(event(randomUUID(), 3, '2026-11-11T10:00:00Z')).expect(200);
  });

  it('VST-05 a "Failed" webhook saves failed and blocks publishing with a checklist row', async () => {
    const v = await videoCourse();
    await hook(event(v.videoId, 5, '2026-11-11T10:00:00Z')).expect(200);
    expect((await status(v.lessonId)).status).toBe('failed');
    const r = await readiness(v.courseId);
    expect(r.ready).toBe(false);
    expect(r.blocking_issues.find((b: { code: string }) => b.code === 'video_failed')?.message).toBe(
      '1 video failed to process. Open the lesson and replace the video before publishing.',
    );
    const gate = r.checklist.flatMap((s: { gates: Array<{ label: string; status: string }> }) => s.gates).find((g: { label: string }) => g.label === 'No video failed to process');
    expect(gate?.status).toBe('fail');
  });

  it('VST-06 order and repeats: an older event, a repeat and status 4 never move a ready video back', async () => {
    const v = await videoCourse();
    const done = event(v.videoId, 3, '2026-11-11T10:05:00Z');
    await hook(done).expect(200);
    await hook(event(v.videoId, 1, '2026-11-11T10:01:00Z')).expect(200); // older, arrives late
    await hook(done).expect(200); // the same event again (Bunny retry)
    await hook(event(v.videoId, 4, '2026-11-11T10:06:00Z')).expect(200); // one resolution finished
    expect((await status(v.lessonId)).status).toBe('ready');
  });

  it('VST-07 after a replace, events for the old video do not touch the lesson', async () => {
    const v = await videoCourse();
    const oldVideo = v.videoId;
    await upload(v.lessonId); // replaced: the lesson now plays a new video, still processing
    await hook(event(oldVideo, 5, '2026-11-11T10:00:00Z')).expect(200);
    expect((await status(v.lessonId)).status).toBe('processing');
  });

  it("VST-08 the open editor's encode-status check saves what Bunny says", async () => {
    const v = await videoCourse();
    bunny.set(v.videoId, { status: 5, encodeProgress: 0, length: 0 });
    const res = await get(`/api/v1/admin/lessons/${v.lessonId}/video/encode-status`).expect(200);
    expect(res.body.state).toBe('error');
    expect((await status(v.lessonId)).status).toBe('failed');
  });

  it('VST-09 the safety job saves what Bunny says and alerts once for a video stuck over 2 hours', async () => {
    const finished = await videoCourse();
    const stuck = await videoCourse();
    bunny.set(finished.videoId, { status: 4, encodeProgress: 100, length: 30 });
    bunny.set(stuck.videoId, { status: 2, encodeProgress: 10, length: 0 });
    await ds.query(`UPDATE "tenant_${W.sub}".lesson_video SET processing_since = now() - interval '3 hours' WHERE lesson_id = $1`, [stuck.lessonId]);
    const job = app.get(VideoStatusService);
    await job.checkPendingIn(`tenant_${W.sub}`, W.sub);
    expect((await status(finished.lessonId)).status).toBe('ready');
    expect((await status(stuck.lessonId)).status).toBe('processing');
    expect(alerts.filter((a) => a.includes(stuck.lessonId))).toHaveLength(1);
    await job.checkPendingIn(`tenant_${W.sub}`, W.sub); // the next run: no second alert
    expect(alerts.filter((a) => a.includes(stuck.lessonId))).toHaveLength(1);
  });

  it('VST-10 OP205 the safety job fills the length of a ready video that has none, and asks Bunny only for those', async () => {
    const noLength = await videoCourse();
    const withLength = await videoCourse();
    const purged = await videoCourse();
    // Bunny said "finished" before it knew the length: ready, but no length saved.
    bunny.set(noLength.videoId, { status: 4, encodeProgress: 100, length: 0 });
    bunny.set(withLength.videoId, { status: 4, encodeProgress: 100, length: 40 });
    bunny.set(purged.videoId, { status: 4, encodeProgress: 100, length: 0 });
    const job = app.get(VideoStatusService);
    await job.checkPendingIn(`tenant_${W.sub}`, W.sub);
    expect(await status(noLength.lessonId)).toMatchObject({ status: 'ready', length: null });
    expect(await status(withLength.lessonId)).toMatchObject({ status: 'ready', length: 40 });
    await ds.query(`UPDATE "tenant_${W.sub}".lesson_video SET bunny_purged_at = now() WHERE lesson_id = $1`, [purged.lessonId]);

    bunny.set(noLength.videoId, { status: 4, encodeProgress: 100, length: 22 });
    const asked = jest.spyOn(BunnyStreamService.prototype, 'getStatus');
    asked.mockClear();
    await job.checkPendingIn(`tenant_${W.sub}`, W.sub);
    expect(await status(noLength.lessonId)).toMatchObject({ status: 'ready', length: 22 });
    const ids = asked.mock.calls.map((c) => c[0]);
    expect(ids).toContain(noLength.videoId);
    expect(ids).not.toContain(withLength.videoId);
    expect(ids).not.toContain(purged.videoId);

    asked.mockClear();
    await job.checkPendingIn(`tenant_${W.sub}`, W.sub); // once saved, never asked again
    expect(asked.mock.calls.map((c) => c[0])).not.toContain(noLength.videoId);
  });
});
