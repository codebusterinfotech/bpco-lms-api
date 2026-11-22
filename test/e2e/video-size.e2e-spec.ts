// test/e2e/video-size.e2e-spec.ts
//
// SEC62 / DEC-79: a video goes straight from the browser to Bunny, so the size the browser
// declares is only an early check. The real size of the uploaded file comes from Bunny:
// when the lesson editor sees encoding finish, and from a regular job for the rest. Written
// as the attack: a browser that declares 1 byte. Bunny's answers are faked (no network).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { BunnyStreamService } from '../../src/common/services/bunny-stream.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { VideoSizeService } from '../../src/modules/courses/services/video-size.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const W = { sub: 'videosize', email: 'admin@videosize.test', password: 'Admin@12345' };
const MB = 1024 * 1024;

describe("A video's storage size comes from Bunny (SEC62)", () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let cookie = '';
  /** What Bunny reports per video ID. */
  const bunny = new Map<string, { original: number; total: number; ready: boolean }>();

  const http = () => request(app.getHttpServer());
  const post = (url: string, body: object = {}) => http().post(url).set('Host', hostFor(W.sub)).set('Cookie', cookie).send(body);
  const get = (url: string) => http().get(url).set('Host', hostFor(W.sub)).set('Cookie', cookie);

  /** A video lesson whose browser upload declared 1 byte. */
  const cheatedVideo = async () => {
    const course = await post('/api/v1/admin/courses', { category_id: await testCategoryId(app, W.sub), title: `Videos ${randomUUID()}`, short_description: 'x' }).expect(201);
    const mod = await post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lessonId = (await post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Video', content_type: 'video' }).expect(201)).body.id as string;
    const videoId = (await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1 }).expect(201)).body.video_id as string;
    await post(`/api/v1/admin/lessons/${lessonId}/video/finalize`, { video_id: videoId, size_bytes: 1 }).expect(201);
    return { courseId: course.body.id as string, lessonId, videoId };
  };
  const saved = async (lessonId: string, courseId: string) => {
    const [v] = await ds.query(`SELECT file_size_bytes, size_confirmed_at FROM "tenant_${W.sub}".lesson_video WHERE lesson_id = $1`, [lessonId]);
    const [c] = await ds.query(`SELECT storage_bytes FROM "tenant_${W.sub}".courses WHERE id = $1`, [courseId]);
    return { size: Number(v.file_size_bytes), confirmed: v.size_confirmed_at !== null, course: Number(c.storage_bytes) };
  };

  beforeAll(async () => {
    jest.spyOn(BunnyStreamService.prototype, 'configured', 'get').mockReturnValue(true);
    jest.spyOn(BunnyStreamService.prototype, 'createVideo').mockImplementation(async () => randomUUID());
    jest.spyOn(BunnyStreamService.prototype, 'getStatus').mockImplementation(async () => ({ status: 4, encodeProgress: 100, length: 30 }));
    jest.spyOn(BunnyStreamService.prototype, 'videoSizes').mockImplementation(async (id: string) => bunny.get(id) ?? { original: 0, total: 0, ready: false });
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: W.sub,
      name: 'Video Size Co',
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

  it('VS-01 the editor sees encoding finish: the 1-byte claim becomes the real file size', async () => {
    const v = await cheatedVideo();
    expect(await saved(v.lessonId, v.courseId)).toEqual({ size: 1, confirmed: false, course: 1 });
    bunny.set(v.videoId, { original: 3 * MB, total: 36 * MB, ready: true });
    await get(`/api/v1/admin/lessons/${v.lessonId}/video/encode-status`).expect(200);
    // The original file, not everything Bunny stores for it (DEC-79).
    expect(await saved(v.lessonId, v.courseId)).toEqual({ size: 3 * MB, confirmed: true, course: 3 * MB });
  });

  it('VS-02 the regular job confirms the rest, and keeps asking about videos Bunny has not measured', async () => {
    const measured = await cheatedVideo();
    const notYet = await cheatedVideo();
    bunny.set(measured.videoId, { original: 7 * MB, total: 50 * MB, ready: true });
    await app.get(VideoSizeService).confirmPendingIn(`tenant_${W.sub}`);
    expect(await saved(measured.lessonId, measured.courseId)).toEqual({ size: 7 * MB, confirmed: true, course: 7 * MB });
    expect(await saved(notYet.lessonId, notYet.courseId)).toEqual({ size: 1, confirmed: false, course: 1 });
  });

  // OP72: Bunny's total (original + encoded copies) is saved for our own cost checks, only
  // once encoding has finished; the plan still counts the original only (DEC-79).
  const total = async (lessonId: string) => {
    const [v] = await ds.query(`SELECT bunny_total_bytes FROM "tenant_${W.sub}".lesson_video WHERE lesson_id = $1`, [lessonId]);
    return v.bunny_total_bytes === null ? null : Number(v.bunny_total_bytes);
  };
  const askedAbout = (videoId: string) =>
    (BunnyStreamService.prototype.videoSizes as unknown as jest.Mock).mock.calls.filter((c) => c[0] === videoId).length;

  it('VS-04 encoding finished: Bunny total saved next to the original, the plan still counts the original', async () => {
    const v = await cheatedVideo();
    expect(await total(v.lessonId)).toBeNull();
    bunny.set(v.videoId, { original: 3 * MB, total: 36 * MB, ready: true });
    await get(`/api/v1/admin/lessons/${v.lessonId}/video/encode-status`).expect(200);
    expect(await total(v.lessonId)).toBe(36 * MB);
    expect(await saved(v.lessonId, v.courseId)).toEqual({ size: 3 * MB, confirmed: true, course: 3 * MB });
  });

  it('VS-05 original measured before encoding finished: no total yet, the job saves it later and then stops asking', async () => {
    const v = await cheatedVideo();
    bunny.set(v.videoId, { original: 4 * MB, total: 4 * MB, ready: false });
    await app.get(VideoSizeService).confirmPendingIn(`tenant_${W.sub}`);
    expect(await saved(v.lessonId, v.courseId)).toEqual({ size: 4 * MB, confirmed: true, course: 4 * MB });
    expect(await total(v.lessonId)).toBeNull(); // would undercount: encoded copies not made yet
    bunny.set(v.videoId, { original: 4 * MB, total: 40 * MB, ready: true });
    const r = await app.get(VideoSizeService).confirmPendingIn(`tenant_${W.sub}`);
    expect(r.totalsSaved).toBeGreaterThanOrEqual(1);
    expect(await total(v.lessonId)).toBe(40 * MB);
    expect(await saved(v.lessonId, v.courseId)).toEqual({ size: 4 * MB, confirmed: true, course: 4 * MB });
    const calls = askedAbout(v.videoId);
    await app.get(VideoSizeService).confirmPendingIn(`tenant_${W.sub}`);
    expect(askedAbout(v.videoId)).toBe(calls);
  });

  it('VS-06 a replaced video starts with no total, so the old video total never sticks', async () => {
    const v = await cheatedVideo();
    bunny.set(v.videoId, { original: 2 * MB, total: 20 * MB, ready: true });
    await app.get(VideoSizeService).confirmPendingIn(`tenant_${W.sub}`);
    expect(await total(v.lessonId)).toBe(20 * MB);
    const next = (await post(`/api/v1/admin/lessons/${v.lessonId}/video/tus-ticket`, { size_bytes: 1 }).expect(201)).body.video_id as string;
    await post(`/api/v1/admin/lessons/${v.lessonId}/video/finalize`, { video_id: next, size_bytes: 1 }).expect(201);
    expect(await total(v.lessonId)).toBeNull();
  });

  it('VS-03 a real size over the plan: nothing is deleted, the next upload is refused', async () => {
    await ds.query(`UPDATE public.tenants SET storage_gb = 1 WHERE subdomain = $1`, [W.sub]);
    const big = await cheatedVideo();
    bunny.set(big.videoId, { original: 2 * 1024 * MB, total: 9 * 1024 * MB, ready: true });
    await app.get(VideoSizeService).confirmPendingIn(`tenant_${W.sub}`);
    expect((await saved(big.lessonId, big.courseId)).size).toBe(2 * 1024 * MB);
    const course = await post('/api/v1/admin/courses', { category_id: await testCategoryId(app, W.sub), title: 'After the limit', short_description: 'x' }).expect(201);
    const mod = await post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lessonId = (await post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Video', content_type: 'video' }).expect(201)).body.id;
    const refused = await post(`/api/v1/admin/lessons/${lessonId}/video/tus-ticket`, { size_bytes: 1 });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    const [kept] = await ds.query(`SELECT count(*)::int AS n FROM "tenant_${W.sub}".lesson_video WHERE lesson_id = $1`, [big.lessonId]);
    expect(kept.n).toBe(1);
  });
});
