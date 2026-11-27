// test/e2e/content-retention.e2e-spec.ts
//
// OP79 (DEC-182): deleted content is kept 30 days (the workspace's retention days), replaced
// or removed content 7 days, then it is removed from Bunny; it stops counting towards storage
// at once, and a file a live lesson still uses is never removed. Files go through the queue
// public.storage_file_cleanup. Bunny Storage is faked: uploads get the workspace address
// production stores (/api/v1/media/t/<workspace id>/...), and every removal is recorded.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { BunnyStorageService } from '../../src/common/services/bunny-storage.service';
import { BunnyStreamService } from '../../src/common/services/bunny-stream.service';
import { TeamAlertService } from '../../src/common/services/team-alert.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { BunnyRetentionService } from '../../src/modules/courses/services/bunny-retention.service';
import { StorageFileCleanupService } from '../../src/modules/courses/services/storage-file-cleanup.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const SUB = 'retention79';
const SCHEMA = `tenant_${SUB}`;
const ADMIN = { email: 'admin@retention79.test', password: 'Admin@12345' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const pdf = (size: number) => Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(size, 32)]);

describe('Deleted content 30 days, replaced content 7 days (OP79)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let cookie = '';
  let moduleId = '';
  /** Every key Bunny was asked to remove, and whether removals work. */
  let removed: string[] = [];
  let bunnyDown = false;
  let alerts: string[] = [];

  const http = () => request(app.getHttpServer());
  const post = (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const patch = (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const del = (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie);
  const upload = (url: string, buf: Buffer, name: string, type?: string, field = 'file') =>
    http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).attach(field, buf, type ? { filename: name, contentType: type } : name);
  /** Stored size of a lesson's text pictures (pictures are saved as WebP, so not the PNG size). */
  const pictureBytes = async (lessonId: string, unused: boolean) =>
    Number((await ds.query(
      `SELECT COALESCE(SUM(file_size_bytes), 0) AS b FROM "${SCHEMA}".lesson_text_images WHERE lesson_id = $1 AND (unused_since IS NOT NULL) = $2`,
      [lessonId, unused],
    ))[0].b);
  const cleanup = () => app.get(StorageFileCleanupService);

  const lesson = async (type: 'pdf' | 'image_gallery' | 'text') =>
    (await post(`/api/v1/admin/modules/${moduleId}/lessons`, { title: `${type} ${randomUUID()}`, content_type: type }).expect(201)).body.id as string;
  const keyOf = (stored: string) => stored.replace(/^\/api\/v1\/media\//, '').split('?')[0];
  const pdfKey = async (lessonId: string) =>
    keyOf((await ds.query(`SELECT storage_key FROM "${SCHEMA}".lesson_pdf WHERE lesson_id = $1`, [lessonId]))[0].storage_key);
  const queued = async (key: string) =>
    (await ds.query(`SELECT reason, state, attempts, not_before > now() + interval '6 days' AS waits_7_days FROM public.storage_file_cleanup WHERE storage_key = $1`, [key]))[0];
  const makeDue = (key: string) => ds.query(`UPDATE public.storage_file_cleanup SET not_before = now() - interval '1 minute' WHERE storage_key = $1`, [key]);
  /** What a text lesson must count: its saved text plus the pictures still in that text (OP79, LF22). */
  const textLessonShouldCount = async (lessonId: string) => {
    const [{ content_html }] = await ds.query(`SELECT content_html FROM "${SCHEMA}".lesson_text WHERE lesson_id = $1`, [lessonId]);
    return Buffer.byteLength(content_html, 'utf8') + (await pictureBytes(lessonId, false));
  };
  const lessonBytes = async (lessonId: string) =>
    Number((await ds.query(`SELECT storage_bytes FROM "${SCHEMA}".lessons WHERE id = $1`, [lessonId]))[0].storage_bytes);

  beforeAll(async () => {
    jest.spyOn(BunnyStorageService.prototype, 'configured', 'get').mockReturnValue(true);
    jest.spyOn(BunnyStorageService.prototype, 'upload').mockImplementation(
      async (key: string) => ({ key, url: `/api/v1/media/${key}` }) as unknown as Awaited<ReturnType<BunnyStorageService['upload']>>,
    );
    jest.spyOn(BunnyStorageService.prototype, 'removeResult').mockImplementation(async (key: string) => {
      removed.push(key);
      return bunnyDown ? { ok: false, error: 'Bunny answered 503: down' } : { ok: true };
    });
    jest.spyOn(TeamAlertService.prototype, 'send').mockImplementation(async (title: string, message: string) => {
      alerts.push(`${title}: ${message}`);
    });
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Retention Co',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[]);
    const course = (await post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Retention', short_description: 'x' }).expect(201)).body;
    moduleId = (await post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body.id;
  });

  beforeEach(() => {
    removed = [];
    bunnyDown = false;
    alerts = [];
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('CR-01 a replaced PDF waits 7 days, then the old file is removed; only the new one counts', async () => {
    const id = await lesson('pdf');
    await upload(`/api/v1/admin/lessons/${id}/pdf`, pdf(5000), 'old.pdf', 'application/pdf').expect(201);
    const oldKey = await pdfKey(id);
    await upload(`/api/v1/admin/lessons/${id}/pdf`, pdf(2000), 'new.pdf', 'application/pdf').expect(201);
    const newKey = await pdfKey(id);
    expect(await queued(oldKey)).toMatchObject({ reason: 'replaced', state: 'waiting', waits_7_days: true });
    expect(await lessonBytes(id)).toBeLessThan(5000);

    await cleanup().deleteDue();
    expect(removed).not.toContain(oldKey); // not before the 7 days

    await makeDue(oldKey);
    await cleanup().deleteDue();
    expect(removed).toContain(oldKey);
    expect(removed).not.toContain(newKey);
    expect(await queued(oldKey)).toMatchObject({ state: 'done' });
  });

  it('CR-02 a removed gallery image waits 7 days, then its file is removed', async () => {
    const id = await lesson('image_gallery');
    const g = (await upload(`/api/v1/admin/lessons/${id}/gallery`, PNG, 'g.png', 'image/png', 'files').expect(201)).body;
    const image = g.images[0];
    const [{ storage_key }] = await ds.query(`SELECT storage_key FROM "${SCHEMA}".lesson_gallery_images WHERE id = $1`, [image.id]);
    await del(`/api/v1/admin/lessons/${id}/gallery/${image.id}`).expect(200);
    const key = keyOf(storage_key);
    expect(await queued(key)).toMatchObject({ reason: 'removed', waits_7_days: true });
    expect(await lessonBytes(id)).toBe(0);
    await makeDue(key);
    await cleanup().deleteDue();
    expect(removed).toContain(key);
  });

  it('CR-03 a picture left out of the saved text stops counting at once and goes after 7 days', async () => {
    const id = await lesson('text');
    const keep: string = (await upload(`/api/v1/admin/lessons/${id}/text/images`, PNG, 'keep.png').expect(201)).body.url;
    const drop: string = (await upload(`/api/v1/admin/lessons/${id}/text/images`, PNG, 'drop.png').expect(201)).body.url;
    await patch(`/api/v1/admin/lessons/${id}/text`, { content_html: `<p>x</p><img src="${keep}"><img src="${drop}">` }).expect(200);
    expect(await lessonBytes(id)).toBe(await textLessonShouldCount(id));
    await patch(`/api/v1/admin/lessons/${id}/text`, { content_html: `<p>x</p><img src="${keep}">` }).expect(200);
    expect(await pictureBytes(id, true)).toBeGreaterThan(0); // the dropped picture is marked unused...
    expect(await lessonBytes(id)).toBe(await textLessonShouldCount(id)); // ...and no longer counts

    const rows = await ds.query(`SELECT storage_key, unused_since FROM "${SCHEMA}".lesson_text_images WHERE lesson_id = $1 ORDER BY created_at`, [id]);
    const dropKey = keyOf(rows.find((r: { unused_since: Date | null }) => r.unused_since).storage_key);
    const keepKey = keyOf(rows.find((r: { unused_since: Date | null }) => !r.unused_since).storage_key);

    await cleanup().sweepIn(SCHEMA);
    expect(await queued(dropKey)).toBeUndefined(); // not before the 7 days

    await ds.query(`UPDATE "${SCHEMA}".lesson_text_images SET unused_since = now() - interval '8 days' WHERE unused_since IS NOT NULL AND lesson_id = $1`, [id]);
    await cleanup().sweepIn(SCHEMA);
    expect(await queued(dropKey)).toMatchObject({ reason: 'unused_picture' });
    await cleanup().deleteDue();
    expect(removed).toContain(dropKey);
    expect(removed).not.toContain(keepKey);
    expect(await ds.query(`SELECT 1 FROM "${SCHEMA}".lesson_text_images WHERE lesson_id = $1`, [id])).toHaveLength(1);
  });

  it('CR-04 a picture put back into the text before removal is kept, and counts again', async () => {
    const id = await lesson('text');
    const url: string = (await upload(`/api/v1/admin/lessons/${id}/text/images`, PNG, 'back.png').expect(201)).body.url;
    await patch(`/api/v1/admin/lessons/${id}/text`, { content_html: `<p>x</p>` }).expect(200);
    await ds.query(`UPDATE "${SCHEMA}".lesson_text_images SET unused_since = now() - interval '8 days' WHERE lesson_id = $1`, [id]);
    await cleanup().sweepIn(SCHEMA);
    const [{ storage_key }] = await ds.query(`SELECT storage_key FROM "${SCHEMA}".lesson_text_images WHERE lesson_id = $1`, [id]);
    const key = keyOf(storage_key);
    expect(await queued(key)).toMatchObject({ reason: 'unused_picture', state: 'waiting' });

    expect(await pictureBytes(id, false)).toBe(0);
    await patch(`/api/v1/admin/lessons/${id}/text`, { content_html: `<p>x</p><img src="${url}">` }).expect(200);
    expect(await pictureBytes(id, true)).toBe(0); // in use again...
    expect(await lessonBytes(id)).toBe(await textLessonShouldCount(id)); // ...and counted again
    await cleanup().deleteDue();
    expect(removed).not.toContain(key);
    expect(await queued(key)).toMatchObject({ state: 'kept' });
    expect(await ds.query(`SELECT 1 FROM "${SCHEMA}".lesson_text_images WHERE lesson_id = $1`, [id])).toHaveLength(1);
  });

  it('CR-05 a lesson deleted past the retention days: its files are removed and it can no longer be restored', async () => {
    const id = await lesson('pdf');
    await upload(`/api/v1/admin/lessons/${id}/pdf`, pdf(1000), 'a.pdf', 'application/pdf').expect(201);
    const key = await pdfKey(id);
    await del(`/api/v1/admin/lessons/${id}`).expect((r) => expect(r.status).toBeLessThan(300));

    await app.get(BunnyRetentionService).purgeTenant(SCHEMA);
    expect(await queued(key)).toBeUndefined(); // deleted just now: nothing yet, still restorable

    await ds.query(`UPDATE "${SCHEMA}".lessons SET deleted_at = now() - interval '31 days' WHERE id = $1`, [id]);
    await app.get(BunnyRetentionService).purgeTenant(SCHEMA);
    expect(await queued(key)).toMatchObject({ reason: 'lesson_deleted', state: 'waiting' });
    await app.get(BunnyRetentionService).purgeTenant(SCHEMA); // a second night queues nothing new
    expect(await ds.query(`SELECT 1 FROM public.storage_file_cleanup WHERE lesson_id = $1`, [id])).toHaveLength(1);

    await cleanup().deleteDue();
    expect(removed).toContain(key);
    const restore = await post(`/api/v1/admin/lessons/${id}/restore`);
    expect(restore.status).toBe(409);
    expect(restore.body.code).toBe('lesson_files_purged');
  });

  it('CR-09 OP156 without Bunny Stream (videos) set up, the nightly run still queues the files of content deleted past the retention days', async () => {
    const stream = jest.spyOn(BunnyStreamService.prototype, 'configured', 'get').mockReturnValue(false);
    try {
      const id = await lesson('pdf');
      await upload(`/api/v1/admin/lessons/${id}/pdf`, pdf(1000), 'c.pdf', 'application/pdf').expect(201);
      const key = await pdfKey(id);
      await del(`/api/v1/admin/lessons/${id}`).expect((r) => expect(r.status).toBeLessThan(300));
      await ds.query(`UPDATE "${SCHEMA}".lessons SET deleted_at = now() - interval '31 days' WHERE id = $1`, [id]);
      await app.get(BunnyRetentionService).purgeExpired(); // the real nightly entry point
      expect(await queued(key)).toMatchObject({ reason: 'lesson_deleted', state: 'waiting' });
    } finally {
      stream.mockRestore();
    }
  });

  it('CR-10 OP156 the delete check of a lesson or module carries the workspace retention days (instructors cannot read the settings)', async () => {
    const id = await lesson('text');
    const [{ course_id: courseId }] = await ds.query(`SELECT course_id FROM "${SCHEMA}".lessons WHERE id = $1`, [id]);
    await ds.query(`UPDATE "${SCHEMA}".tenant_settings SET bunny_video_delete_after_days = 45`);
    try {
      const impact = (await post(`/api/v1/admin/courses/${courseId}/destructive-impact`, { action: 'delete_lesson', target_id: id }).expect((r) => expect(r.status).toBeLessThan(300))).body;
      expect(impact.retention_days).toBe(45);
      const mod = (await post(`/api/v1/admin/courses/${courseId}/destructive-impact`, { action: 'delete_module', target_id: moduleId }).expect((r) => expect(r.status).toBeLessThan(300))).body;
      expect(mod.retention_days).toBe(45);
    } finally {
      await ds.query(`UPDATE "${SCHEMA}".tenant_settings SET bunny_video_delete_after_days = 30`);
    }
  });

  it('CR-06 a module deleted past the retention days cannot be restored once its files are queued', async () => {
    const course = (await post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Mod ${randomUUID()}`, short_description: 'x' }).expect(201)).body;
    const mod = (await post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'Gone' }).expect(201)).body.id as string;
    const id = (await post(`/api/v1/admin/modules/${mod}/lessons`, { title: 'P', content_type: 'pdf' }).expect(201)).body.id as string;
    await upload(`/api/v1/admin/lessons/${id}/pdf`, pdf(1000), 'm.pdf', 'application/pdf').expect(201);
    await del(`/api/v1/admin/modules/${mod}`).expect((r) => expect(r.status).toBeLessThan(300));
    await ds.query(`UPDATE "${SCHEMA}".modules SET deleted_at = deleted_at - interval '31 days' WHERE id = $1`, [mod]);
    await ds.query(`UPDATE "${SCHEMA}".lessons SET deleted_at = deleted_at - interval '31 days' WHERE module_id = $1`, [mod]);
    await app.get(BunnyRetentionService).purgeTenant(SCHEMA);
    const restore = await post(`/api/v1/admin/modules/${mod}/restore`);
    expect(restore.status).toBe(409);
    expect(restore.body.code).toBe('module_files_purged');
  });

  it('CR-07 a failed removal is retried later; after 10 attempts it is marked failed and alerted once', async () => {
    const id = await lesson('pdf');
    await upload(`/api/v1/admin/lessons/${id}/pdf`, pdf(1000), 'f1.pdf', 'application/pdf').expect(201);
    const oldKey = await pdfKey(id);
    await upload(`/api/v1/admin/lessons/${id}/pdf`, pdf(1000), 'f2.pdf', 'application/pdf').expect(201);
    bunnyDown = true;
    await makeDue(oldKey);
    await cleanup().deleteDue();
    expect(await queued(oldKey)).toMatchObject({ state: 'waiting', attempts: 1 });
    // OP31: Bunny's real reason is kept on the row, not a general line.
    expect((await ds.query(`SELECT last_error FROM public.storage_file_cleanup WHERE storage_key = $1`, [oldKey]))[0].last_error).toBe('Bunny answered 503: down');
    await ds.query(`UPDATE public.storage_file_cleanup SET attempts = 9, not_before = now() - interval '1 minute' WHERE storage_key = $1`, [oldKey]);
    await cleanup().deleteDue();
    expect(await queued(oldKey)).toMatchObject({ state: 'failed', attempts: 10 });
    expect(alerts.filter((a) => a.includes(oldKey))).toHaveLength(1);
  });

  it('CR-08 a file outside the workspace folder is never removed', async () => {
    const key = `t/${randomUUID()}/pdf/not-ours.pdf`;
    await ds.query(
      `INSERT INTO public.storage_file_cleanup (storage_key, schema_name, reason, not_before) VALUES ($1, $2, 'replaced', now() - interval '1 minute')`,
      [key, SCHEMA],
    );
    await cleanup().deleteDue();
    expect(removed).not.toContain(key);
    expect(await queued(key)).toMatchObject({ state: 'kept' });
  });
});
