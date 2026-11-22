// test/e2e/bunny-cleanup.e2e-spec.ts
//
// LF73 (user chose b and a, 2026-11-11): one clean-up queue (public.bunny_video_cleanup)
// for every Bunny video that has to go: replaced uploads (7 days later, OP79), abandoned uploads (24 hours later),
// videos of lessons deleted past the retention days, and every video of a purged
// workspace. A job deletes them, never a live lesson's current video, and after 10
// failed attempts marks the row failed and alerts the team once (LF77). Bunny is faked.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { BunnyStreamService } from '../../src/common/services/bunny-stream.service';
import { BunnyStorageService } from '../../src/common/services/bunny-storage.service';
import { TeamAlertService } from '../../src/common/services/team-alert.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { BunnyCleanupService } from '../../src/modules/courses/services/bunny-cleanup.service';
import { BunnyRetentionService } from '../../src/modules/courses/services/bunny-retention.service';
import { WorkspacePurgeService } from '../../src/modules/internal/workspace-purge.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const W = { sub: 'bunnyclean', email: 'admin@bunnyclean.test', password: 'Admin@12345' };
const W2 = { sub: 'bunnyclean2', email: 'admin@bunnyclean2.test', password: 'Admin@12345' };
const SCHEMA = `tenant_${W.sub}`;

describe('Bunny clean-up queue (LF73)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const cookies: Record<string, string> = {};
  let alerts: string[] = [];
  /** Every delete Bunny was asked for, and whether it should work. */
  let deleteCalls: string[] = [];
  let bunnyDown = false;

  const http = () => request(app.getHttpServer());
  const post = (sub: string, url: string, body: object = {}) => http().post(url).set('Host', hostFor(sub)).set('Cookie', cookies[sub]).send(body);
  const cleanup = () => app.get(BunnyCleanupService);

  const videoLesson = async (sub = W.sub) => {
    const course = await post(sub, '/api/v1/admin/courses', { category_id: await testCategoryId(app, sub), title: `Clean ${randomUUID()}`, short_description: 'x' }).expect(201);
    const mod = await post(sub, `/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    return (await post(sub, `/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Video', content_type: 'video' }).expect(201)).body.id as string;
  };
  const ticket = async (lessonId: string, sub = W.sub) =>
    (await post(sub, `/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1000, content_type: 'video/mp4' }).expect(201)).body.video_id as string;
  const upload = async (lessonId: string, sub = W.sub) => {
    const id = await ticket(lessonId, sub);
    await post(sub, `/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id: id, size_bytes: 1000 }).expect(201);
    return id;
  };
  /** Moves a ticket's times into the past, as if it was issued and used `hours` ago. */
  const age = (videoId: string, hours: number, schema = SCHEMA) =>
    ds.query(
      `UPDATE "${schema}".video_upload_tickets
          SET issued_at = issued_at - make_interval(hours => $2), used_at = used_at - make_interval(hours => $2)
        WHERE bunny_video_id = $1`,
      [videoId, hours],
    );
  const queued = async (videoId: string) =>
    (await ds.query(`SELECT reason, state, attempts, last_error, not_before FROM public.bunny_video_cleanup WHERE bunny_video_id = $1`, [videoId]))[0];

  beforeAll(async () => {
    jest.spyOn(BunnyStreamService.prototype, 'configured', 'get').mockReturnValue(true);
    jest.spyOn(BunnyStreamService.prototype, 'createVideo').mockImplementation(async () => randomUUID());
    jest.spyOn(BunnyStreamService.prototype, 'getStatus').mockImplementation(async () => ({ status: 2, encodeProgress: 10, length: 0 }));
    jest.spyOn(BunnyStreamService.prototype, 'videoSizes').mockImplementation(async () => ({ original: 0, total: 0, ready: false }));
    jest.spyOn(BunnyStreamService.prototype, 'deleteVideoResult').mockImplementation(async (id: string) => {
      deleteCalls.push(id);
      return bunnyDown ? { ok: false, error: 'Bunny answered 500' } : { ok: true };
    });
    jest.spyOn(TeamAlertService.prototype, 'send').mockImplementation(async (title: string, message: string) => {
      alerts.push(`${title}: ${message}`);
    });
    app = await createTestApp();
    ds = app.get(DataSource);
    for (const w of [W, W2]) {
      await app.get(TenantProvisioningService).provision({
        subdomain: w.sub,
        name: `Clean ${w.sub}`,
        kind: 'paid',
        authMode: 'both',
        firstAdminEmail: w.email,
        firstAdminName: 'Admin',
        firstAdminPasswordHash: await bcrypt.hash(w.password, 10),
      });
      cookies[w.sub] = cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(w.sub)).send({ email: w.email, password: w.password }).expect(200)).headers['set-cookie'] as unknown as string[]);
    }
  });

  beforeEach(() => {
    alerts = [];
    deleteCalls = [];
    bunnyDown = false;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('BCL-01 a video replaced over 7 days ago is deleted; the current one stays (OP79)', async () => {
    const lessonId = await videoLesson();
    const oldVideo = await upload(lessonId);
    const current = await upload(lessonId);
    await age(oldVideo, 8 * 24);
    await age(current, 7 * 24 + 1); // the newer video was saved 7 days and 1 hour ago
    await cleanup().sweepIn(SCHEMA);
    await cleanup().deleteDue();
    expect(deleteCalls).toContain(oldVideo);
    expect(deleteCalls).not.toContain(current);
    expect(await queued(oldVideo)).toMatchObject({ reason: 'replaced', state: 'done' });
    expect(await queued(current)).toBeUndefined();
    expect(await ds.query(`SELECT 1 FROM public.bunny_video_lessons WHERE bunny_video_id = $1`, [oldVideo])).toHaveLength(0);
  });

  it('BCL-02 a video replaced less than 7 days ago waits (OP79)', async () => {
    const lessonId = await videoLesson();
    const oldVideo = await upload(lessonId);
    await age(oldVideo, 30 * 24); // uploaded long ago
    const newer = await upload(lessonId);
    await age(newer, 2 * 24); // replaced 2 days ago: the old 24-hour rule would have deleted it
    await cleanup().sweepIn(SCHEMA);
    expect(await queued(oldVideo)).toBeUndefined();
  });

  it('BCL-03 an upload never finished is deleted after 24 hours, not before', async () => {
    const lessonId = await videoLesson();
    const abandoned = await ticket(lessonId);
    const recent = await ticket(lessonId);
    await age(abandoned, 25);
    await age(recent, 1);
    await cleanup().sweepIn(SCHEMA);
    await cleanup().deleteDue();
    expect(await queued(abandoned)).toMatchObject({ reason: 'abandoned', state: 'done' });
    expect(deleteCalls).toContain(abandoned);
    expect(await queued(recent)).toBeUndefined();
  });

  it("BCL-04 a lesson's current video is never deleted, even when queued", async () => {
    const lessonId = await videoLesson();
    const current = await upload(lessonId);
    await ds.query(
      `INSERT INTO public.bunny_video_cleanup (bunny_video_id, schema_name, lesson_id, reason, not_before)
       VALUES ($1, $2, $3, 'replaced', now() - interval '1 minute')`,
      [current, SCHEMA, lessonId],
    );
    await cleanup().deleteDue();
    expect(deleteCalls).not.toContain(current);
    expect((await queued(current)).state).toBe('kept');
  });

  it('BCL-05 a failed delete is retried later; after 10 attempts it is marked failed and alerted once', async () => {
    const lessonId = await videoLesson();
    const abandoned = await ticket(lessonId);
    await age(abandoned, 25);
    await cleanup().sweepIn(SCHEMA);
    bunnyDown = true;
    await cleanup().deleteDue();
    const first = await queued(abandoned);
    expect(first).toMatchObject({ state: 'waiting', attempts: 1, last_error: 'Bunny answered 500' });
    expect(new Date(first.not_before).getTime()).toBeGreaterThan(Date.now());

    await ds.query(`UPDATE public.bunny_video_cleanup SET attempts = 9, not_before = now() - interval '1 minute' WHERE bunny_video_id = $1`, [abandoned]);
    await cleanup().deleteDue();
    expect(await queued(abandoned)).toMatchObject({ state: 'failed', attempts: 10 });
    expect(alerts.filter((a) => a.includes(abandoned))).toHaveLength(1);

    deleteCalls = [];
    await cleanup().deleteDue();
    expect(deleteCalls).not.toContain(abandoned);
    expect(alerts.filter((a) => a.includes(abandoned))).toHaveLength(1);
  });

  it('BCL-06 a lesson deleted past the retention days: its video goes through the queue', async () => {
    const lessonId = await videoLesson();
    const video = await upload(lessonId);
    await ds.query(`UPDATE "${SCHEMA}".lessons SET deleted_at = now() - interval '31 days' WHERE id = $1`, [lessonId]);
    await app.get(BunnyRetentionService).purgeTenant(SCHEMA);
    expect(deleteCalls).not.toContain(video); // not deleted inline any more
    expect(await queued(video)).toMatchObject({ reason: 'lesson_deleted', state: 'waiting' });
    await cleanup().deleteDue();
    expect(deleteCalls).toContain(video);
    expect(await queued(video)).toMatchObject({ state: 'done' });
    const [v] = await ds.query(`SELECT bunny_purged_at FROM "${SCHEMA}".lesson_video WHERE lesson_id = $1`, [lessonId]);
    expect(v.bunny_purged_at).not.toBeNull();
  });

  it('BCL-07 a purged workspace queues every video it had and is dropped even while Bunny is down', async () => {
    const schema2 = `tenant_${W2.sub}`;
    const lessonId = await videoLesson(W2.sub);
    const replaced = await upload(lessonId, W2.sub);
    const current = await upload(lessonId, W2.sub);
    const abandoned = await ticket(lessonId, W2.sub);
    const purge = app.get(WorkspacePurgeService);
    const storage = (purge as unknown as { storage: BunnyStorageService }).storage;
    jest.spyOn(storage, 'removeChecked').mockResolvedValue(true);
    jest.spyOn(storage, 'removeFolder').mockResolvedValue(true);
    await ds.query(`UPDATE public.tenants SET status = 'deleted', purge_after = now() - interval '1 minute' WHERE subdomain = $1`, [W2.sub]);
    bunnyDown = true;
    const results = await purge.purgeDue();
    expect(results.find((r) => r.purged)).toBeTruthy();
    expect(await ds.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = $1`, [schema2])).toHaveLength(0);
    for (const id of [replaced, current, abandoned]) expect(await queued(id)).toMatchObject({ reason: 'workspace_deleted', state: 'waiting' });
    expect(await ds.query(`SELECT 1 FROM public.bunny_video_lessons WHERE schema_name = $1`, [schema2])).toHaveLength(0);

    bunnyDown = false;
    await cleanup().deleteDue();
    expect(deleteCalls).toEqual(expect.arrayContaining([replaced, current, abandoned]));
    for (const id of [replaced, current, abandoned]) expect((await queued(id)).state).toBe('done');
  });
});
