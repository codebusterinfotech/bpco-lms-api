// test/e2e/karyakars-import.e2e-spec.ts
//
// SW31 (user 2026-12-28): the company's people come in with a command: each is a learner with their
// number as Employee ID, their gender, and every place and designation they have. All people here are made up.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { decryptEmail } from '../../src/common/crypto/email-crypto';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { makeSsoToken } from '../../src/common/sso-token';
import { importKaryakars, KaryakarRow, KaryakarsImportResult } from '../../src/database/karyakars-import';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { applyTenantMigrations } from '../../src/database/tenant-migrations';
import { createTestApp, hostFor } from './helpers';

const KEY = 'karyakar-test-key-0123456789abcd'; // 32 characters, test only
const one: KaryakarRow = { kno: 501, company_id: 9001, name: 'Asha Test Person', name_g: 'આશા', gender: 'female', mobile: '9000000001', posts: [[10, 9], [11, 8]] };
const two: KaryakarRow = { kno: 502, company_id: 9002, name: 'Ravi Test Person', name_g: null, gender: 'male', mobile: null, posts: [[11, 9]] };

describe('Import of the company people (SW31)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let tenantId: string;
  const SUB = 'karyaco';
  const SCHEMA = `tenant_${SUB}`;
  const load = (rows: KaryakarRow[]): Promise<KaryakarsImportResult> =>
    ds.transaction(async (m) => {
      await m.query(`SET LOCAL search_path TO "${SCHEMA}", public`);
      return importKaryakars(m, tenantId, rows);
    });
  const person = async (kno: number) => (await ds.query(`SELECT * FROM "${SCHEMA}".users WHERE employee_id = $1`, [String(kno)]))[0];
  const posts = async (kno: number) =>
    (await ds.query(`SELECT place_id, designation_id FROM "${SCHEMA}".user_places WHERE user_id = $1 ORDER BY 1, 2`, [(await person(kno)).id])).map(
      (r: { place_id: number; designation_id: number }) => [r.place_id, r.designation_id],
    );
  const people = async () => (await ds.query(`SELECT count(*)::int AS n FROM "${SCHEMA}".users`))[0].n as number;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Karyakar Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: 'admin@karyaco.test', firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });
    tenantId = (await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [SUB]))[0].id;
    await ds.query(`INSERT INTO "${SCHEMA}".place_master (id, type, kind, name, wing, lft, rgt) VALUES (10, 'mandal', 'BSC Mandal', 'A', 'female', 1, 2), (11, 'mandal', 'BSC Mandal', 'B', 'male', 3, 4)`);
  });

  afterAll(async () => {
    delete process.env.SSO_ENC_KEY;
    jest.restoreAllMocks();
    await app.close();
  });

  it('KRY-01 SW31 a list with a fault is refused as a whole, and the message gives the number, never the name', async () => {
    const before = await people();
    await expect(load([])).rejects.toThrow(/no people/);
    await expect(load([one, one])).rejects.toThrow(/Number 501: the number is there twice/);
    await expect(load([one, { ...two, posts: [[99, 9]] }])).rejects.toThrow(/Number 502: place 99 is not in the place master/);
    await expect(load([{ ...one, posts: [[10, 1]] }])).rejects.toThrow(/designation 1 is not in the list/);
    await expect(load([{ ...one, posts: [] }])).rejects.toThrow(/no place and designation/);
    await expect(load([{ ...one, gender: 'x' as 'male' }])).rejects.toThrow(/gender "x"/);
    await expect(load([{ ...one, posts: [[99, 9]] }])).rejects.not.toThrow(/Asha/);
    expect(await people()).toBe(before);
  });

  it('KRY-02 SW31 each person is an active learner with number, both names, gender, mobile and all their places', async () => {
    expect(await load([one, two])).toEqual({ added: 2, updated: 0, posts: 3 });
    const p = await person(501);
    expect(p).toMatchObject({ name: 'Asha Test Person', name_g: 'આશા', gender: 'female', mobile: '9000000001', status: 'active', company_person_id: 9001 });
    expect(p.designation).toBe((await ds.query(`SELECT name FROM "${SCHEMA}".designations WHERE id IN (8, 9) ORDER BY hierarchy LIMIT 1`))[0].name);
    expect(decryptEmail(p.email_enc)).toBe('k501@karyakar.invalid');
    expect(await posts(501)).toEqual([[10, 9], [11, 8]]);
    expect(await ds.query(`SELECT role FROM "${SCHEMA}".user_roles WHERE user_id = $1`, [p.id])).toEqual([{ role: 'learner' }]);
    expect(await ds.query(`SELECT status, identity_id FROM public.user_directory WHERE tenant_user_id = $1`, [p.id])).toEqual([{ status: 'active', identity_id: p.identity_id }]);
    expect(MailService.prototype.send).not.toHaveBeenCalled();
  });

  it('KRY-03 SW31 the same list again changes nothing; a changed person is updated and keeps status and login', async () => {
    const before = await person(501);
    expect(await load([one, two])).toEqual({ added: 0, updated: 0, posts: 3 });
    await ds.query(`UPDATE "${SCHEMA}".users SET status = 'deactivated' WHERE id = $1`, [before.id]);
    expect(await load([{ ...one, name: 'Asha New Name', posts: [[11, 9]] }])).toEqual({ added: 0, updated: 1, posts: 1 });
    expect(await person(501)).toMatchObject({ id: before.id, name: 'Asha New Name', status: 'deactivated', identity_id: before.identity_id });
    expect(await posts(501)).toEqual([[11, 9]]);
    expect(await posts(502)).toEqual([[11, 9]]); // not in this file: left alone
  });

  it('KRY-04 SW31 an imported person signs in with the token of the client app', async () => {
    process.env.SSO_ENC_KEY = KEY;
    const token = makeSsoToken('502', Buffer.from(KEY), Math.floor(Date.now() / 1000), 'x');
    const res = await request(app.getHttpServer()).post('/api/v1/sso/token').set('Host', hostFor(SUB)).send({ t: token }).expect(200);
    expect(res.body.url).toContain('exchange=');
  });

  it('KRY-05 SW31 two people in the LMS with the same number stop the import', async () => {
    await ds.query(`UPDATE "${SCHEMA}".users SET employee_id = '502' WHERE employee_id = '501'`);
    await expect(load([two])).rejects.toThrow(/Number 502: two people in the LMS/);
  });

  it('KRY-06 SW31 the next deploys leave people and places alone', async () => {
    await applyTenantMigrations(ds, SCHEMA);
    expect((await ds.query(`SELECT count(*)::int AS n FROM "${SCHEMA}".user_places`))[0].n).toBe(2);
  });

  it('KRY-07 SW31 no mail goes to a made-up address', async () => {
    jest.restoreAllMocks();
    const mail = app.get(MailService);
    const gmail = jest.spyOn(mail as unknown as { gmailConfigured: () => boolean }, 'gmailConfigured');
    expect(await mail.send({ to: 'k501@karyakar.invalid', subject: 's', text: 't' })).toBe(false);
    expect(gmail).not.toHaveBeenCalled();
  });
});
