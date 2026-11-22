// test/e2e/image-optimise.e2e-spec.ts
//
// LF67 (user 2026-11-13, 1a + 2a): every LMS picture upload is saved as an optimised WebP
// and only the WebP is kept. Turned the right way up, hidden photo details removed, shrunk
// to a longest side per kind (gallery 2400, text 1600, cover 1920, square 800), transparency
// and animation kept, unreadable pictures refused. Pictures are built in code (no laptop files).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { readFileSync } from 'fs';
import { join } from 'path';
import sharp from 'sharp';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

/** A 6000 x 4000 camera-like JPG (8.5 MB) shot sideways (orientation 6) with GPS details. */
const cameraJpg = () =>
  sharp({ create: { width: 6000, height: 4000, channels: 3, background: { r: 90, g: 140, b: 200 }, noise: { type: 'gaussian', mean: 120, sigma: 20 } } })
    .jpeg({ quality: 85 })
    .withMetadata({ orientation: 6 })
    .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '19/1 4/1 0/1' } })
    .toBuffer();

/** A 3000 x 3000 PNG with a see-through half. */
const seeThroughPng = () =>
  sharp({ create: { width: 3000, height: 3000, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer();

/** A 1 x 1 GIF with two different frames (animated). */
const animatedGif = () => {
  const frame = (lzw: number) => [0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x00, 0x02, 0x02, lzw, 0x01, 0x00];
  return Buffer.from([
    ...Buffer.from('GIF89a', 'latin1'), 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255,
    0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0', 'latin1'), 3, 1, 0, 0, 0,
    ...frame(0x44), ...frame(0x4c), 0x3b,
  ]);
};

const longSide = (m: sharp.Metadata) => Math.max(m.width ?? 0, m.height ?? 0);

describe('Pictures are saved as optimised WebP (LF67)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'imgopt';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@imgopt.test', password: 'Admin@12345' };
  let cookie = '';
  let courseId = '';
  let moduleId = '';

  const http = () => request(app.getHttpServer());
  const as = () => ({
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    upload: (url: string, field: string, files: Array<[Buffer, string]>) => {
      const r = http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie);
      for (const [buf, name] of files) r.attach(field, buf, name);
      return r;
    },
  });
  const lesson = async (title: string, type: string) =>
    (await as().post(`/api/v1/admin/modules/${moduleId}/lessons`, { title, content_type: type }).expect(201)).body.id as string;
  const galleryRows = (lessonId: string) =>
    ds.query(`SELECT storage_key, file_name, file_size_bytes FROM ${SCHEMA}.lesson_gallery_images WHERE lesson_id = $1 ORDER BY sort_order`, [lessonId]);
  /** The stored file (tests have no Bunny: files go to uploads/). */
  const storedFile = (url: string) => readFileSync(join(process.cwd(), 'uploads', url.replace(/^\/uploads\//, '')));
  const fromDataUrl = (v: string) => Buffer.from(v.slice(v.indexOf(',') + 1), 'base64');

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Image Optimise Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = cookiesFrom(
      (await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[],
    );
    courseId = (await as().post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Pictures', short_description: 'x' }).expect(201)).body.id;
    moduleId = (await as().post(`/api/v1/admin/courses/${courseId}/modules`, { title: 'M' }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('IO-01 a camera photo in a gallery: WebP, upright, at most 2400 px, no GPS, much lighter, counted at its new size', async () => {
    const id = await lesson('Gallery', 'image_gallery');
    const jpg = await cameraJpg();
    await as().upload(`/api/v1/admin/lessons/${id}/gallery`, 'files', [[jpg, 'holiday.jpg']]).expect(201);
    const [row] = await galleryRows(id);
    expect(row.storage_key).toMatch(/\/gallery\/[0-9a-f-]+\.webp$/);
    expect(row.file_name).toBe('holiday.jpg');
    const webp = storedFile(row.storage_key);
    const m = await sharp(webp).metadata();
    expect(m.format).toBe('webp');
    expect([m.width, m.height]).toEqual([1600, 2400]); // shot sideways: turned upright
    expect(m.exif).toBeUndefined();
    expect(webp.length).toBeLessThan(jpg.length / 5);
    expect(Number(row.file_size_bytes)).toBe(webp.length);
  });

  it('IO-02 a see-through PNG keeps its transparency', async () => {
    const id = await lesson('Logo gallery', 'image_gallery');
    await as().upload(`/api/v1/admin/lessons/${id}/gallery`, 'files', [[await seeThroughPng(), 'logo.png']]).expect(201);
    const m = await sharp(storedFile((await galleryRows(id))[0].storage_key)).metadata();
    expect(m.format).toBe('webp');
    expect(m.hasAlpha).toBe(true);
    expect(longSide(m)).toBe(2400);
  });

  it('IO-03 an animated GIF stays animated; a small picture is never enlarged', async () => {
    const id = await lesson('Moving gallery', 'image_gallery');
    await as().upload(`/api/v1/admin/lessons/${id}/gallery`, 'files', [[animatedGif(), 'wave.gif']]).expect(201);
    const m = await sharp(storedFile((await galleryRows(id))[0].storage_key), { animated: true }).metadata();
    expect(m.format).toBe('webp');
    expect(m.pages).toBe(2);
    expect(m.width).toBe(1);
  });

  it('IO-04 a picture that cannot be read is refused with a clear message; nothing of the batch is stored', async () => {
    const id = await lesson('Broken gallery', 'image_gallery');
    const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(500, 7)]);
    const res = await as()
      .upload(`/api/v1/admin/lessons/${id}/gallery`, 'files', [[await seeThroughPng(), 'ok.png'], [broken, 'broken.jpg']])
      .expect(400);
    expect(res.body.error?.code ?? res.body.code).toBe('image_unreadable');
    expect(JSON.stringify(res.body)).toContain('This picture could not be read. Please save it again as JPG or PNG and upload it.');
    expect(await galleryRows(id)).toHaveLength(0);
  });

  it('IO-05 a picture in a text lesson: WebP, at most 1600 px', async () => {
    const id = await lesson('Text', 'text');
    const up = await as().upload(`/api/v1/admin/lessons/${id}/text/images`, 'file', [[await cameraJpg(), 'photo.jpg']]).expect(201);
    const [img] = await ds.query(`SELECT storage_key FROM ${SCHEMA}.lesson_text_images WHERE lesson_id = $1`, [id]);
    expect(img.storage_key).toMatch(/\/text-images\/[0-9a-f-]+\.webp$/);
    expect(up.body.url).toBeTruthy();
    const m = await sharp(storedFile(img.storage_key)).metadata();
    expect(m.format).toBe('webp');
    expect(longSide(m)).toBe(1600);
  });

  it('IO-06 course cover and square thumbnail sent as JPG are kept as WebP (1920 and 800 px)', async () => {
    const jpg = (await sharp({ create: { width: 4000, height: 2250, channels: 3, background: '#3366aa' } }).jpeg().toBuffer()).toString('base64');
    await as().patch(`/api/v1/admin/courses/${courseId}`, {
      cover_image_url: `data:image/jpeg;base64,${jpg}`,
      thumbnail_url: `data:image/jpeg;base64,${jpg}`,
    }).expect(200);
    const [c] = await ds.query(`SELECT cover_image_url, thumbnail_url FROM ${SCHEMA}.courses WHERE id = $1`, [courseId]);
    expect(c.cover_image_url).toMatch(/^data:image\/webp;base64,/);
    expect(c.thumbnail_url).toMatch(/^data:image\/webp;base64,/);
    expect(longSide(await sharp(fromDataUrl(c.cover_image_url)).metadata())).toBe(1920);
    expect(longSide(await sharp(fromDataUrl(c.thumbnail_url)).metadata())).toBe(800);
  });

  it('IO-07 a cover that cannot be read is refused; clearing a cover still works', async () => {
    const res = await as().patch(`/api/v1/admin/courses/${courseId}`, { cover_image_url: `data:image/png;base64,${Buffer.alloc(64, 1).toString('base64')}` }).expect(400);
    expect(res.body.error?.code ?? res.body.code).toBe('image_unreadable');
    await as().patch(`/api/v1/admin/courses/${courseId}`, { cover_image_url: null }).expect(200);
    const [c] = await ds.query(`SELECT cover_image_url FROM ${SCHEMA}.courses WHERE id = $1`, [courseId]);
    expect(c.cover_image_url).toBeNull();
  });
});
