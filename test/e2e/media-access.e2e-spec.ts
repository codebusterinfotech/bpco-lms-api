// test/e2e/media-access.e2e-spec.ts
//
// BP-1.10 / GL-9: /media/* only for a signed-in member of the workspace that
// owns the file; certificates / signatures / logos never served there.
// Bunny Storage is faked (no network). Covers docs/design/BP-1.10-media-access.md §4.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { mkdirSync, unlinkSync, writeFileSync } from 'fs';
import { get as httpGet } from 'http';
import { AddressInfo } from 'net';
import { join } from 'path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';
import { BunnyStorageService } from '../../src/common/services/bunny-storage.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';

const A = { sub: 'mediaone', email: 'admin@mediaone.test', password: 'Admin@12345' };
const B = { sub: 'mediatwo', email: 'admin@mediatwo.test', password: 'Admin@12345' };

describe('Media access (BP-1.10)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let tenantA = '';
  let cookieA = '';
  let cookieB = '';
  let lessonId = '';
  const uploadedKeys: string[] = [];

  const http = () => request(app.getHttpServer());
  const media = (sub: string, key: string, cookie = '') => {
    const r = http().get(`/api/v1/media/${key}`).set('Host', hostFor(sub));
    return cookie ? r.set('Cookie', cookie) : r;
  };

  const provision = async (w: typeof A) =>
    app.get(TenantProvisioningService).provision({
      subdomain: w.sub,
      name: `${w.sub} Corp`,
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: w.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(w.password, 10),
    });
  const signIn = async (w: typeof A) =>
    cookiesFrom(
      (await http().post('/api/v1/auth/login').set('Host', hostFor(w.sub)).send({ email: w.email, password: w.password }).expect(200))
        .headers['set-cookie'] as unknown as string[],
    );

  beforeAll(async () => {
    // Fake Bunny Storage: uploads are remembered, every object reads back as "file-bytes".
    jest.spyOn(BunnyStorageService.prototype, 'configured', 'get').mockReturnValue(true);
    jest.spyOn(BunnyStorageService.prototype, 'upload').mockImplementation(async (key: string) => {
      uploadedKeys.push(key);
      return { key, url: `/api/v1/media/${key}` };
    });
    jest
      .spyOn(BunnyStorageService.prototype, 'fetchObject')
      .mockImplementation(async (_key: string, range?: string) =>
        new Response('file-bytes', {
          status: range ? 206 : 200,
          headers: { 'content-type': 'application/pdf', ...(range ? { 'content-range': 'bytes 0-3/10' } : {}) },
        }),
      );

    app = await createTestApp();
    ds = app.get(DataSource);
    await provision(A);
    await provision(B);
    [{ id: tenantA }] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [A.sub]);
    cookieA = await signIn(A);
    cookieB = await signIn(B);

    const api = (url: string, body: object) => http().post(url).set('Host', hostFor(A.sub)).set('Cookie', cookieA).send(body);
    const course = await api('/api/v1/admin/courses', { category_id: await testCategoryId(app, A.sub), title: 'Media course', short_description: 'x' }).expect(201);
    const mod = await api(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    lessonId = (await api(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Notes', content_type: 'pdf' }).expect(201)).body.id;
    await http()
      .post(`/api/v1/admin/lessons/${lessonId}/pdf`)
      .set('Host', hostFor(A.sub))
      .set('Cookie', cookieA)
      .attach('file', Buffer.from('%PDF-1.4\n%%EOF\n'), { filename: 'n.pdf', contentType: 'application/pdf' })
      .expect((r) => expect(r.status).toBeLessThan(300));
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('new uploads are stored under the workspace and linked through /media/', async () => {
    expect(uploadedKeys).toHaveLength(1);
    expect(uploadedKeys[0]).toMatch(new RegExp(`^t/${tenantA}/pdf/[0-9a-f-]+\\.pdf$`));
    const [row] = await ds.query(`SELECT storage_key FROM "tenant_${A.sub}".lesson_pdf WHERE lesson_id = $1`, [lessonId]);
    expect(row.storage_key).toBe(`/api/v1/media/${uploadedKeys[0]}`);
  });

  it('the owning workspace member gets the file (with Range)', async () => {
    const res = await media(A.sub, uploadedKeys[0], cookieA).expect(200);
    expect(res.headers['cache-control']).toBe('private, max-age=3600');
    await media(A.sub, uploadedKeys[0], cookieA).set('Range', 'bytes=0-3').expect(206);
  });

  it('signed out: refused', async () => {
    await media(A.sub, uploadedKeys[0]).expect(401);
  });

  it("another workspace's member: not found, also with the key copied to their own address", async () => {
    await media(B.sub, uploadedKeys[0], cookieB).expect(404);
  });

  it('SEC44 a file outside the workspace folder is never served, even when a typed link names it', async () => {
    // The attack: workspace B's admin types a link ending in another file's key into
    // their own course cover, which used to make that key count as "linked here".
    const apiB = (url: string, body: object) => http().post(url).set('Host', hostFor(B.sub)).set('Cookie', cookieB).send(body);
    const courseB = await apiB('/api/v1/admin/courses', { category_id: await testCategoryId(app, B.sub), title: 'B course', short_description: 'x' }).expect(201);
    await http()
      .patch(`/api/v1/admin/courses/${courseB.body.id}`)
      .set('Host', hostFor(B.sub))
      .set('Cookie', cookieB)
      .send({ cover_image_url: 'https://anything.example/pdf/legacy-1.pdf' })
      .expect(200);
    await media(B.sub, 'pdf/legacy-1.pdf', cookieB).expect(404);

    // A real link to a file without the prefix does not open it either.
    await ds.query(`UPDATE "tenant_${A.sub}".lesson_pdf SET storage_key = '/api/v1/media/pdf/legacy-1.pdf' WHERE lesson_id = $1`, [lessonId]);
    await media(A.sub, 'pdf/legacy-1.pdf', cookieA).expect(404);
  });

  it('certificates, signatures and logos are never served here, even signed in', async () => {
    await media(A.sub, 'certificates/ELV-2026-000001.pdf', cookieA).expect(404);
    await media(A.sub, 'certificates/signatures/abc.png', cookieA).expect(404);
    await media(A.sub, `branding/tenant_${A.sub}/logo.png`, cookieA).expect(404);
    await media(A.sub, `t/${tenantA}/../certificates/x.pdf`, cookieA).expect(404);
  });

  it('SEC37 encoded paths cannot leave the workspace folder, and never reach storage', async () => {
    const fetchObject = jest.mocked(BunnyStorageService.prototype.fetchObject);
    fetchObject.mockClear();
    const t = `t/${tenantA}`;
    const attacks = [
      `${t}/%252e%252e/%252e%252e/certificates/CERT-XYZ-2026-000001.pdf`,
      `${t}/%2e%2e/%2e%2e/certificates/x.pdf`,
      `${t}/%252e%252e/other-tenant/pdf/x.pdf`,
      `${t}/%25252e%25252e/x.pdf`,
      `${t}/..%2fx.pdf`,
      `${t}/%2e%2e%5cx.pdf`,
      `${t}/pdf/`,
      `${t}//pdf/x.pdf`,
      `${t}/.hidden`,
      `%252e%252e/%252e%252e/`,
    ];
    for (const key of attacks) await media(A.sub, key, cookieA).expect(404);
    // Badly encoded: refused by the router before it reaches this route.
    await media(A.sub, `${t}/%E0%A4%A`, cookieA).expect(400);
    expect(fetchObject).not.toHaveBeenCalled();
  });

  it('SEC37 a normal file of this workspace still opens', async () => {
    await media(A.sub, `t/${tenantA}/pdf/3f2a-file_1.pdf`, cookieA).expect(200);
  });

  it('SEC52 an upload is stored as what its bytes are: a page or an SVG posing as an image is refused', async () => {
    const api = (url: string, body: object) => http().post(url).set('Host', hostFor(A.sub)).set('Cookie', cookieA).send(body);
    const course = await api('/api/v1/admin/courses', { category_id: await testCategoryId(app, A.sub), title: 'Gallery course', short_description: 'x' }).expect(201);
    const mod = await api(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const gallery = (await api(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Pics', content_type: 'image_gallery' }).expect(201)).body.id;
    const upload = (files: Array<[Buffer, string, string]>) => {
      const r = http().post(`/api/v1/admin/lessons/${gallery}/gallery`).set('Host', hostFor(A.sub)).set('Cookie', cookieA);
      for (const [data, filename, contentType] of files) r.attach('files', data, { filename, contentType });
      return r;
    };
    // A real 1 x 1 PNG (LF67: pictures are now read and saved as WebP, so the bytes must be a real picture).
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const page = Buffer.from('<html><script>alert(1)</script></html>');
    const before = uploadedKeys.length;

    // A page that claims to be a PNG; alongside a real one, nothing of the batch is stored.
    const fake = await upload([[png, 'ok.png', 'image/png'], [page, 'x.html', 'image/png']]).expect(400);
    expect(fake.body.code ?? fake.body.error?.code).toBe('unsupported_file_type');
    await upload([[Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'x.svg', 'image/svg+xml']]).expect(400);
    expect(uploadedKeys.length).toBe(before);

    // A real PNG is stored as a picture whatever its name says: .webp since LF67.
    await upload([[png, 'photo.html', 'image/png']]).expect((r) => expect(r.status).toBeLessThan(300));
    expect(uploadedKeys.slice(before)).toEqual([expect.stringMatching(new RegExp(`^t/${tenantA}/gallery/[0-9a-f-]+\\.webp$`))]);
  });

  it('SEC52 /media/ answers with its own type and never as a page, whatever storage says', async () => {
    const fetchObject = jest.mocked(BunnyStorageService.prototype.fetchObject);
    const asPage = async () => new Response('<script>alert(1)</script>', { status: 200, headers: { 'content-type': 'text/html' } });
    fetchObject.mockImplementationOnce(asPage);
    const pdf = await media(A.sub, `t/${tenantA}/pdf/a.pdf`, cookieA).expect(200);
    expect(pdf.headers['content-type']).toMatch(/^application\/pdf/);
    expect(pdf.headers['x-content-type-options']).toBe('nosniff');
    expect(pdf.headers['content-security-policy']).toContain('sandbox');

    fetchObject.mockImplementationOnce(asPage);
    const html = await media(A.sub, `t/${tenantA}/gallery/old.html`, cookieA).expect(200);
    expect(html.headers['content-type']).toMatch(/^application\/octet-stream/);
    expect(html.headers['content-disposition']).toBe('attachment');
  });

  it('SEC61 a file is streamed as it arrives, never loaded whole into memory first', async () => {
    // Storage sends the first part and then nothing more: the browser must already have it.
    let cancelled = false;
    jest.mocked(BunnyStorageService.prototype.fetchObject).mockImplementationOnce(async () =>
      new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('first-part')), cancel: () => { cancelled = true; } }), { status: 200 }),
    );
    const server = app.getHttpServer();
    if (!server.listening) await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    const first = await new Promise<string>((resolve, reject) => {
      const req = httpGet(
        { host: '127.0.0.1', port, path: `/api/v1/media/t/${tenantA}/pdf/big.pdf`, headers: { Host: hostFor(A.sub), Cookie: cookieA } },
        (res) => res.once('data', (chunk: Buffer) => { clearTimeout(timer); resolve(chunk.toString()); req.destroy(); }),
      );
      req.on('error', () => undefined);
      const timer = setTimeout(() => { req.destroy(); reject(new Error('nothing arrived: the file was held back until complete')); }, 3000);
    });
    expect(first).toBe('first-part');
    await new Promise((r) => setTimeout(r, 200));
    expect(cancelled).toBe(true); // the browser left: storage is not read any further
  });

  it('LF31 a file opened directly in a tab (or embedded) is refused; the viewers still get it', async () => {
    const key = `t/${tenantA}/pdf/a.pdf`;
    for (const dest of ['document', 'iframe', 'embed', 'object']) {
      await media(A.sub, key, cookieA).set('Sec-Fetch-Dest', dest).expect(404);
    }
    for (const dest of ['empty', 'image', 'audio']) {
      await media(A.sub, key, cookieA).set('Sec-Fetch-Dest', dest).expect(200);
    }
  });

  it('SEC61 with the CDN set up: lesson content gets a signed CDN link, and /media/ is closed', async () => {
    process.env.BUNNY_STORAGE_CDN_HOST = 'files-test.b-cdn.net';
    process.env.BUNNY_STORAGE_TOKEN_KEY = 'test-token-key';
    try {
      const [{ storage_key }] = await ds.query(`SELECT storage_key FROM "tenant_${A.sub}".lesson_pdf WHERE lesson_id = $1`, [lessonId]);
      const key = String(storage_key).replace('/api/v1/media/', '');
      await ds.query(`UPDATE "tenant_${A.sub}".lesson_pdf SET storage_key = $2 WHERE lesson_id = $1`, [lessonId, `/api/v1/media/t/${tenantA}/pdf/signed.pdf`]);
      const res = await http().get(`/api/v1/admin/lessons/${lessonId}/pdf`).set('Host', hostFor(A.sub)).set('Cookie', cookieA).expect(200);
      expect(res.body.pdf_url).toMatch(new RegExp(`^https://files-test\\.b-cdn\\.net/t/${tenantA}/pdf/signed\\.pdf\\?token=[A-Za-z0-9_-]+&expires=\\d+$`));
      // The database still holds the plain address, never a signed link.
      const [row] = await ds.query(`SELECT storage_key FROM "tenant_${A.sub}".lesson_pdf WHERE lesson_id = $1`, [lessonId]);
      expect(row.storage_key).toBe(`/api/v1/media/t/${tenantA}/pdf/signed.pdf`);
      await media(A.sub, `t/${tenantA}/pdf/signed.pdf`, cookieA).expect(404);
      await ds.query(`UPDATE "tenant_${A.sub}".lesson_pdf SET storage_key = $2 WHERE lesson_id = $1`, [lessonId, `/api/v1/media/${key}`]);
    } finally {
      delete process.env.BUNNY_STORAGE_CDN_HOST;
      delete process.env.BUNNY_STORAGE_TOKEN_KEY;
    }
  });

  it("SEC61 with the CDN set up: a cover naming another workspace's file is not signed", async () => {
    process.env.BUNNY_STORAGE_CDN_HOST = 'files-test.b-cdn.net';
    process.env.BUNNY_STORAGE_TOKEN_KEY = 'test-token-key';
    try {
      const apiB = (url: string, body: object) => http().post(url).set('Host', hostFor(B.sub)).set('Cookie', cookieB).send(body);
      const courseB = await apiB('/api/v1/admin/courses', { category_id: await testCategoryId(app, B.sub), title: 'B cover course', short_description: 'x' }).expect(201);
      const res = await http()
        .patch(`/api/v1/admin/courses/${courseB.body.id}`)
        .set('Host', hostFor(B.sub))
        .set('Cookie', cookieB)
        .send({ cover_image_url: `/api/v1/media/t/${tenantA}/pdf/signed.pdf` })
        .expect(200);
      expect(res.body.cover_image_url).toBe(`/api/v1/media/t/${tenantA}/pdf/signed.pdf`);
    } finally {
      delete process.env.BUNNY_STORAGE_CDN_HOST;
      delete process.env.BUNNY_STORAGE_TOKEN_KEY;
    }
  });

  it('OP141 on production /media/ is always closed, even with storage set up and no CDN signing', async () => {
    const env = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      await media(A.sub, uploadedKeys[0], cookieA).expect(404);
    } finally {
      process.env.NODE_ENV = env;
    }
    await media(A.sub, uploadedKeys[0], cookieA).expect(200); // local (development) unchanged
  });

  it('/uploads (local dev fallback) is served outside production only', async () => {
    const dir = join(process.cwd(), 'uploads');
    mkdirSync(dir, { recursive: true });
    const probe = join(dir, 'bp110-probe.txt');
    writeFileSync(probe, 'probe');
    const env = process.env.NODE_ENV;
    try {
      await http().get('/uploads/bp110-probe.txt').expect(200); // this test app runs as development
      process.env.NODE_ENV = 'production';
      const prod = await createTestApp();
      try {
        await request(prod.getHttpServer()).get('/uploads/bp110-probe.txt').set('Host', hostFor(A.sub)).expect(404);
      } finally {
        await prod.close();
      }
    } finally {
      process.env.NODE_ENV = env;
      unlinkSync(probe);
    }
  });
});
