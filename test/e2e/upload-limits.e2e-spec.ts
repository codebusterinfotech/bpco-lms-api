// test/e2e/upload-limits.e2e-spec.ts
//
// LF83 (user 2026-11-11, choice a): every upload limit comes from public.system_config,
// with the code numbers only as a backup; the admin app reads them from the API.
// LF72: direct-to-Bunny video uploads are held to the same limit, at the ticket, at
// finalize and once Bunny reports the real size. Bunny and the team alert are faked.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { BunnyStreamService } from '../../src/common/services/bunny-stream.service';
import { TeamAlertService } from '../../src/common/services/team-alert.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { VideoStatusService } from '../../src/modules/courses/services/video-status.service';
import { UploadLimitsService } from '../../src/modules/workspace/upload-limits.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const W = { sub: 'uploadlimits', email: 'admin@uploadlimits.test', password: 'Admin@12345' };
const MB = 1024 * 1024;

/** The numbers agreed with the user on 2026-11-11 (LF83). */
const AGREED: Record<string, number> = {
  'file_size_limit.video_bytes': 2048 * MB,
  'file_size_limit.audio_bytes': 100 * MB,
  'file_size_limit.pdf_bytes': 50 * MB,
  'file_size_limit.gallery_image_bytes': 10 * MB,
  'file_size_limit.course_image_bytes': 5 * MB,
  'file_size_limit.lesson_thumbnail_bytes': 5 * MB,
  'file_size_limit.tenant_logo_bytes': 2 * MB,
  'file_size_limit.signature_bytes': 500 * 1024,
  'file_size_limit.lesson_text_bytes': 5 * MB,
  'upload_limit.gallery_files_per_upload': 20,
};

describe('Upload limits come from the database (LF83, LF72)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let cookie = '';
  let alerts: string[] = [];
  let deleted: string[] = [];
  let deleteWorks = true;
  /** What Bunny measured per video ID (original = the uploaded file's size). */
  const measured = new Map<string, number>();

  const http = () => request(app.getHttpServer());
  const post = (url: string, body: object = {}) => http().post(url).set('Host', hostFor(W.sub)).set('Cookie', cookie).send(body);
  const get = (url: string) => http().get(url).set('Host', hostFor(W.sub)).set('Cookie', cookie);

  /** Sets one limit in system_config (as the team would on the server) and drops the cache. */
  const setLimit = async (key: string, value: string) => {
    await ds.query(
      `INSERT INTO public.system_config (key, value) VALUES ($1, $2::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, value],
    );
    app.get(UploadLimitsService).forget();
  };
  const restoreAgreed = async () => {
    for (const [k, v] of Object.entries(AGREED)) await setLimit(k, String(v));
  };

  const lessonOf = async (contentType: string) => {
    const course = await post('/api/v1/admin/courses', { category_id: await testCategoryId(app, W.sub), title: `Limits ${randomUUID()}`, short_description: 'x' }).expect(201);
    const mod = await post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lessonId = (await post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'L', content_type: contentType }).expect(201)).body.id as string;
    return { courseId: course.body.id as string, lessonId };
  };
  const videoRow = async (lessonId: string) =>
    (
      await ds.query(
        `SELECT processing_status, processing_error, bunny_purged_at, size_confirmed_at, file_size_bytes
           FROM "tenant_${W.sub}".lesson_video WHERE lesson_id = $1`,
        [lessonId],
      )
    )[0];

  beforeAll(async () => {
    jest.spyOn(BunnyStreamService.prototype, 'configured', 'get').mockReturnValue(true);
    jest.spyOn(BunnyStreamService.prototype, 'createVideo').mockImplementation(async () => randomUUID());
    jest.spyOn(BunnyStreamService.prototype, 'getStatus').mockImplementation(async () => ({ status: 4, encodeProgress: 100, length: 30 }));
    jest.spyOn(BunnyStreamService.prototype, 'videoSizes').mockImplementation(async (id: string) => ({ original: measured.get(id) ?? 0, total: 0, ready: true }));
    jest.spyOn(BunnyStreamService.prototype, 'deleteVideo').mockImplementation(async (id: string) => {
      if (deleteWorks) deleted.push(id);
      return deleteWorks;
    });
    jest.spyOn(TeamAlertService.prototype, 'send').mockImplementation(async (title: string, message: string) => {
      alerts.push(`${title}: ${message}`);
    });
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: W.sub,
      name: 'Upload Limits Co',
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
    deleted = [];
    deleteWorks = true;
  });

  afterEach(async () => {
    await restoreAgreed();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('ULIM-01 the database holds the agreed numbers and the admin app can read them', async () => {
    const rows: Array<{ key: string; value: unknown }> = await ds.query(
      `SELECT key, value FROM public.system_config WHERE key LIKE 'file_size_limit.%' OR key LIKE 'upload_limit.%'`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]))).toEqual(AGREED); // avatar key gone
    expect((await get('/api/v1/admin/upload-limits').expect(200)).body).toEqual({
      video_bytes: 2048 * MB,
      audio_bytes: 100 * MB,
      pdf_bytes: 50 * MB,
      gallery_image_bytes: 10 * MB,
      gallery_files_per_upload: 20,
      course_image_bytes: 5 * MB,
      lesson_thumbnail_bytes: 5 * MB,
      tenant_logo_bytes: 2 * MB,
      signature_bytes: 500 * 1024,
      lesson_text_bytes: 5 * MB,
    });
  });

  it('ULIM-02 a changed value applies without a restart (PDF upload)', async () => {
    await setLimit('file_size_limit.pdf_bytes', '2048');
    expect((await get('/api/v1/admin/upload-limits').expect(200)).body.pdf_bytes).toBe(2048);
    const { lessonId } = await lessonOf('pdf');
    const res = await http()
      .post(`/api/v1/admin/lessons/${lessonId}/pdf`)
      .set('Host', hostFor(W.sub))
      .set('Cookie', cookie)
      .attach('file', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3000, 32)]), { filename: 'big.pdf', contentType: 'application/pdf' })
      .expect(400);
    expect(res.body).toMatchObject({ code: 'file_too_large', message: 'This PDF is over the 2 KB limit. Please choose a smaller file.' });
  });

  it('ULIM-03 a missing or wrong value falls back to the code number', async () => {
    await setLimit('file_size_limit.pdf_bytes', '"abc"');
    await ds.query(`DELETE FROM public.system_config WHERE key = 'file_size_limit.audio_bytes'`);
    app.get(UploadLimitsService).forget();
    const body = (await get('/api/v1/admin/upload-limits').expect(200)).body;
    expect(body.pdf_bytes).toBe(50 * MB);
    expect(body.audio_bytes).toBe(100 * MB);
  });

  it('ULIM-04 an inline cover image is held to the database value', async () => {
    await setLimit('file_size_limit.course_image_bytes', '1024');
    const { courseId } = await lessonOf('text');
    const cover = `data:image/png;base64,${Buffer.alloc(2048, 1).toString('base64')}`;
    const res = await http()
      .patch(`/api/v1/admin/courses/${courseId}`)
      .set('Host', hostFor(W.sub))
      .set('Cookie', cookie)
      .send({ cover_image_url: cover })
      .expect(400);
    expect(res.body.code).toBe('file_too_large');
  });

  it('ULIM-05 the upload ticket refuses a missing or too-big size and a non-video type', async () => {
    await setLimit('file_size_limit.video_bytes', String(10 * 1024));
    const { lessonId } = await lessonOf('video');
    const big = await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 20 * 1024, content_type: 'video/mp4' }).expect(400);
    expect(big.body).toMatchObject({ code: 'file_too_large', message: 'This video is 20 KB — over the 10 KB limit. Please choose a smaller file.' });
    const none = await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { content_type: 'video/mp4' }).expect(400);
    expect(none.body.code).toBe('size_required');
    const pdf = await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1000, content_type: 'application/pdf' }).expect(400);
    expect(pdf.body).toMatchObject({ code: 'unsupported_file_type', message: 'Only video files can be uploaded to a video lesson.' });
    await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1000, content_type: 'video/mp4' }).expect(201);
  });

  it('ULIM-06 finalize refuses a declared size over the limit', async () => {
    const { lessonId } = await lessonOf('video');
    const videoId = (await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1000, content_type: 'video/mp4' }).expect(201)).body.video_id as string;
    await setLimit('file_size_limit.video_bytes', String(10 * 1024));
    const res = await post(`/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id: videoId, size_bytes: 20 * 1024 }).expect(400);
    expect(res.body.code).toBe('file_too_large');
  });

  it('ULIM-07 a video Bunny measures over the limit is deleted, marked failed and alerted once', async () => {
    await setLimit('file_size_limit.video_bytes', String(10 * 1024));
    const { lessonId } = await lessonOf('video');
    // The browser declares a small size, but uploads a bigger file straight to Bunny.
    const videoId = (await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1000, content_type: 'video/mp4' }).expect(201)).body.video_id as string;
    await post(`/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id: videoId, size_bytes: 1000 }).expect(201);
    measured.set(videoId, 20 * 1024);
    const hooks = app.get(VideoStatusService);
    await hooks.handleWebhook({ VideoGuid: videoId, Status: 3, Timestamp: '2026-11-11T10:00:00Z' });
    const v = await videoRow(lessonId);
    expect(v.processing_status).toBe('failed');
    expect(v.processing_error).toBe('This video is over the 10 KB limit. Upload a smaller file.');
    expect(v.bunny_purged_at).not.toBeNull();
    expect(Number(v.file_size_bytes)).toBe(0);
    expect(deleted).toEqual([videoId]);
    expect(alerts.filter((a) => a.includes(lessonId))).toHaveLength(1);
    // A later "Finished" event does not bring it back.
    await hooks.handleWebhook({ VideoGuid: videoId, Status: 3, Timestamp: '2026-11-11T10:05:00Z' });
    expect((await videoRow(lessonId)).processing_status).toBe('failed');
    expect(alerts.filter((a) => a.includes(lessonId))).toHaveLength(1);
  });

  it('ULIM-08 when Bunny cannot delete it yet, nothing is marked and the next run tries again', async () => {
    await setLimit('file_size_limit.video_bytes', String(10 * 1024));
    const { lessonId } = await lessonOf('video');
    const videoId = (await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1000, content_type: 'video/mp4' }).expect(201)).body.video_id as string;
    await post(`/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id: videoId, size_bytes: 1000 }).expect(201);
    measured.set(videoId, 20 * 1024);
    deleteWorks = false;
    await app.get(VideoStatusService).handleWebhook({ VideoGuid: videoId, Status: 3, Timestamp: '2026-11-11T10:00:00Z' });
    const v = await videoRow(lessonId);
    expect(v.bunny_purged_at).toBeNull();
    expect(v.size_confirmed_at).toBeNull();
    expect(alerts).toHaveLength(0);
  });
});
