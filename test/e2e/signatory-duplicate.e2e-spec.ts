// test/e2e/signatory-duplicate.e2e-spec.ts
//
// LF30: the same signatory cannot be added twice. Among the active signatories of one
// workspace, a name + designation that matches another (ignoring capitals, outer spaces
// and double spaces) is refused on add and on edit. An archived signatory does not block,
// a signatory can be saved with its own name, and another workspace is not affected.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import sharp from 'sharp';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Signatory duplicates (LF30)', () => {
  let app: NestExpressApplication;
  const A = 'sigdupa';
  const B = 'sigdupb';
  const PASSWORD = 'Admin@12345';
  const URL = '/api/v1/admin/certificate-signatories';
  const DUPLICATE = {
    code: 'signatory_duplicate',
    message: 'A signatory with this name and designation already exists. Edit that one instead.',
  };

  const http = () => request(app.getHttpServer());
  const client = (sub: string, cookie: string) => ({
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(sub)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(sub)).set('Cookie', cookie).send(body),
    upload: (url: string, buf: Buffer, contentType: string) =>
      http().post(url).set('Host', hostFor(sub)).set('Cookie', cookie).attach('file', buf, { filename: 'sig.png', contentType }),
    delete: (url: string) => http().delete(url).set('Host', hostFor(sub)).set('Cookie', cookie),
  });
  const provisionAndSignIn = async (sub: string) => {
    const email = `admin@${sub}.test`;
    await app.get(TenantProvisioningService).provision({
      subdomain: sub,
      name: `Sig Dup ${sub}`,
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(PASSWORD, 10),
    });
    const res = await http().post('/api/v1/auth/login').set('Host', hostFor(sub)).send({ email, password: PASSWORD }).expect(200);
    return client(sub, cookiesFrom(res.headers['set-cookie'] as unknown as string[]));
  };
  let adminA: ReturnType<typeof client>;
  let adminB: ReturnType<typeof client>;

  beforeAll(async () => {
    app = await createTestApp();
    adminA = await provisionAndSignIn(A);
    adminB = await provisionAndSignIn(B);
    await adminA.post(URL, { full_name: 'Priya Shah', designation: 'Director', is_default: true }).expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  it('SD-01 adding the same name and designation again is refused', async () => {
    const res = await adminA.post(URL, { full_name: 'Priya Shah', designation: 'Director' }).expect(409);
    expect(res.body).toMatchObject(DUPLICATE);
  });

  it('SD-02 the match ignores capitals, outer spaces and double spaces', async () => {
    const res = await adminA.post(URL, { full_name: '  priya   SHAH ', designation: ' director ' }).expect(409);
    expect(res.body).toMatchObject(DUPLICATE);
  });

  it('SD-03 same name with a different designation is allowed', async () => {
    await adminA.post(URL, { full_name: 'Priya Shah', designation: 'Head of Training' }).expect(201);
  });

  it('SD-04 editing a signatory into a copy of another is refused', async () => {
    const other = await adminA.post(URL, { full_name: 'Ravi Kumar', designation: 'Manager' }).expect(201);
    const res = await adminA.patch(`${URL}/${other.body.id}`, { full_name: 'Priya Shah', designation: 'Director' }).expect(409);
    expect(res.body).toMatchObject(DUPLICATE);
    // Changing only the designation to match is refused too.
    await adminA.patch(`${URL}/${other.body.id}`, { full_name: 'Priya Shah' }).expect(200);
    const res2 = await adminA.patch(`${URL}/${other.body.id}`, { designation: 'director' }).expect(409);
    expect(res2.body).toMatchObject(DUPLICATE);
  });

  it('SD-05 a signatory can be saved with its own name and designation', async () => {
    const me = await adminA.post(URL, { full_name: 'Anita Rao', designation: 'Trainer' }).expect(201);
    await adminA.patch(`${URL}/${me.body.id}`, { full_name: 'Anita Rao', designation: 'Trainer' }).expect(200);
    await adminA.patch(`${URL}/${me.body.id}`, { full_name: 'anita rao' }).expect(200);
  });

  it('SD-06 an archived signatory does not block adding the same person again', async () => {
    const old = await adminA.post(URL, { full_name: 'Suresh Iyer', designation: 'CEO' }).expect(201);
    await adminA.delete(`${URL}/${old.body.id}`).expect(200);
    await adminA.post(URL, { full_name: 'Suresh Iyer', designation: 'CEO' }).expect(201);
  });

  it('SD-07 another workspace can add the same name and designation', async () => {
    await adminB.post(URL, { full_name: 'Priya Shah', designation: 'Director', is_default: true }).expect(201);
  });
  it('SD-SEC74 a signature upload must really be a PNG, whatever the browser says', async () => {
    const sig = await adminA.post(URL, { full_name: 'Neha Rao', designation: 'Signature check' }).expect(201);
    const jpeg = await sharp({ create: { width: 200, height: 60, channels: 3, background: '#ffffff' } }).jpeg().toBuffer();
    const res = await adminA.upload(`${URL}/${sig.body.id}/signature`, jpeg, 'image/png').expect(400);
    expect(res.body.code ?? res.body.error?.code).toBe('unsupported_signature_format');
    const notImage = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    await adminA.upload(`${URL}/${sig.body.id}/signature`, notImage, 'image/png').expect(400);
    const png = await sharp({ create: { width: 200, height: 60, channels: 4, background: '#ffffff00' } }).png().toBuffer();
    await adminA.upload(`${URL}/${sig.body.id}/signature`, png, 'image/png').expect((r) => expect(r.status).toBeLessThan(300));
  });
});
