// test/e2e/workspace-names.e2e-spec.ts
//
// BP-1.9 / DEC-14: workspace naming rules owned by the LMS. Covers
// docs/design/BP-1.9-naming-rules.md §5.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp, signedInternal, useInternalTestKey } from './helpers';
import { ABUSE_BRANDS, BRAND_NAMES, EXTRA_RESERVED_NAMES, OFFENSIVE_WORDS, SYSTEM_NAMES, TECH_RESERVED_NAMES } from '../../src/common/workspace-names';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';

describe('Workspace names (BP-1.9)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;

  const http = () => request(app.getHttpServer());
  const RN = '/api/v1/internal/reserved-names';
  const signed = (method: 'GET' | 'POST' | 'DELETE', path: string, body?: object) => signedInternal(app, method, path, body);
  const check = async (name: string) =>
    (await signed('GET', `/api/v1/internal/workspaces/name-check?name=${encodeURIComponent(name)}`).expect(200)).body;
  const provision = async (subdomain: string) =>
    app.get(TenantProvisioningService).provision({
      subdomain,
      name: `${subdomain} Corp`,
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: `admin@${subdomain}.test`,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });

  beforeAll(async () => {
    useInternalTestKey();
    app = await createTestApp();
    ds = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  it('format rules, each with its own message', async () => {
    expect(await check('ab')).toMatchObject({ ok: false, code: 'TOO_SHORT', message: 'Use at least 3 characters.' });
    expect(await check('a'.repeat(31))).toMatchObject({ ok: false, code: 'TOO_LONG' });
    expect(await check('acme_corp')).toMatchObject({ code: 'BAD_FORMAT', message: expect.stringMatching(/no underscores/) });
    expect(await check('acme corp')).toMatchObject({ code: 'BAD_FORMAT' });
    expect(await check('acmé')).toMatchObject({ code: 'BAD_FORMAT' });
    expect(await check('-acme')).toMatchObject({ code: 'BAD_FORMAT', message: "A hyphen can't be at the start or the end." });
    expect(await check('acme-')).toMatchObject({ code: 'BAD_FORMAT' });
    expect(await check('ac--me')).toMatchObject({ code: 'BAD_FORMAT', message: "Two hyphens can't be next to each other." });
    expect(await check('  Acme-Corp1 ')).toEqual({ ok: true, name: 'acme-corp1' }); // trimmed, lower-cased
  });

  it('reserved in each group, with the "email us" note', async () => {
    for (const name of ['app', 'learn', 'lmsapi', 'superadmin', 'acme-validation', 'demo', 'acme', 'example', 'checkout', 'webmail', 'elevityhub', 'codebuster', 'google', 'razorpay']) {
      const res = await check(name);
      expect(res).toMatchObject({ ok: false, code: 'RESERVED' });
      expect(res.message).toBe('This name is reserved. If you need it, email us at tech@elevityhub.com.');
    }
  });

  it('extra reserved names (demo, sample, platform words): exact only, never routing names', async () => {
    expect(await check('acme-pharma')).toEqual({ ok: true, name: 'acme-pharma' }); // real firms still allowed
    expect(await check('demo-box')).toEqual({ ok: true, name: 'demo-box' }); // reset-demo default
    // Not in SYSTEM_NAMES: the middleware would treat them as non-workspace hosts and cut off existing workspaces.
    // Not in any other group either: the migration would skip a name that is already reserved there.
    const other = [...SYSTEM_NAMES, ...BRAND_NAMES, ...ABUSE_BRANDS, ...OFFENSIVE_WORDS.map((w) => w.word)];
    expect(EXTRA_RESERVED_NAMES.filter((n) => other.includes(n))).toEqual([]);
  });

  it('technical and third-party names: reserved, exact only, in no other list (DEC-48)', async () => {
    for (const name of ['send', 'rsend', 'prod', 'live', 'resend', 'desec', 'namecheap']) {
      expect(await check(name)).toMatchObject({ ok: false, code: 'RESERVED' });
    }
    expect(await check('live-academy')).toEqual({ ok: true, name: 'live-academy' }); // real firms still allowed
    const other = [...SYSTEM_NAMES, ...EXTRA_RESERVED_NAMES, ...BRAND_NAMES, ...ABUSE_BRANDS, ...OFFENSIVE_WORDS.map((w) => w.word)];
    expect(TECH_RESERVED_NAMES.filter((n) => other.includes(n))).toEqual([]);
    expect(new Set(TECH_RESERVED_NAMES).size).toBe(TECH_RESERVED_NAMES.length);
  });

  it('offensive words: 4+ letter ones anywhere, short / ambiguous ones only exact (Q1 a)', async () => {
    expect(await check('porntraining')).toMatchObject({ code: 'RESERVED' });
    expect(await check('sex')).toMatchObject({ code: 'RESERVED' });
    expect(await check('sussex-academy')).toEqual({ ok: true, name: 'sussex-academy' });
    expect(await check('grandiose')).toEqual({ ok: true, name: 'grandiose' });
    expect(await check('googleplus')).toEqual({ ok: true, name: 'googleplus' }); // brands: exact only
  });

  it('taken, including a deleted workspace', async () => {
    await provision('takenco');
    expect(await check('takenco')).toMatchObject({ code: 'TAKEN', message: 'This name is already taken. Try another one.' });
    await ds.query(`UPDATE public.tenants SET deleted_at = now(), status = 'deleted' WHERE subdomain = 'takenco'`);
    expect(await check('takenco')).toMatchObject({ code: 'TAKEN' });
  });

  it('workspace creation refuses a bad name', async () => {
    await expect(provision('bad_name')).rejects.toMatchObject({ response: { code: 'NAME_BAD_FORMAT' } });
    await expect(provision('billing')).rejects.toMatchObject({ response: { code: 'NAME_RESERVED' } });
    await expect(provision('takenco')).rejects.toMatchObject({ response: { code: 'NAME_TAKEN' } });
    const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM public.tenants WHERE subdomain IN ('bad_name','billing')`);
    expect(n).toBe(0);
  });

  it('RN-02 super admin (signed): add and remove abuse words with who did it (audited); system and brand words are protected', async () => {
    await signed('POST', RN, { name: 'scamco', group: 'abuse', note: 'phishing', addedBy: 'Vivek' }).expect(201);
    expect(await check('scamco')).toMatchObject({ code: 'RESERVED' });
    expect((await signed('POST', RN, { name: 'scamco', group: 'abuse', addedBy: 'Vivek' }).expect(409)).body.code).toBe('RESERVED_NAME_EXISTS');
    await signed('POST', RN, { name: 'newsys', group: 'system', addedBy: 'Vivek' }).expect(400); // system lives in code
    await signed('POST', RN, { name: 'nobody', group: 'brand' }).expect(400); // who added it is required

    const list = (await signed('GET', RN).expect(200)).body;
    expect(list.abuse).toEqual(expect.arrayContaining([{ name: 'scamco', matchAnywhere: false, note: 'phishing', addedBy: 'Vivek' }]));
    expect(list.brand.map((r: { name: string }) => r.name)).toContain('elevityhub');

    await signed('DELETE', `${RN}/scamco?by=Vivek`).expect(200);
    expect(await check('scamco')).toEqual({ ok: true, name: 'scamco' });
    expect((await signed('DELETE', `${RN}/app`).expect(409)).body.code).toBe('RESERVED_NAME_PROTECTED');
    expect((await signed('DELETE', `${RN}/elevity`).expect(409)).body.code).toBe('RESERVED_NAME_PROTECTED');
    expect((await signed('DELETE', `${RN}/notreserved`).expect(404)).body.code).toBe('RESERVED_NAME_NOT_FOUND');

    const audits = await ds.query(
      `SELECT action, details FROM public.platform_audit_logs WHERE action LIKE 'reserved_name.%' ORDER BY created_at`,
    );
    expect(audits.map((a: { action: string }) => a.action)).toEqual(['reserved_name.added', 'reserved_name.removed']);
    expect(audits.map((a: { details: { by: string } }) => a.details.by)).toEqual(['Vivek', 'Vivek']);
  });

  it('RN-01 reserved names refuse an unsigned call', async () => {
    await http().get(RN).set('Host', 'api.localtest.me').expect(401);
    await http().post(RN).set('Host', 'api.localtest.me').send({ name: 'xyzzy', group: 'abuse', addedBy: 'x' }).expect(401);
  });

  it('RN-03 the old /superadmin token routes are gone', async () => {
    for (const path of ['/api/v1/superadmin/reserved-names', '/api/v1/superadmin/names/check?name=abc']) {
      await http().get(path).set('Host', 'localhost').set('X-Superadmin-Token', 'test-superadmin-token').expect(404);
    }
    await http().post('/api/v1/superadmin/identities/2fa-reset/approve').set('Host', 'localhost').send({}).expect(404);
  });

  it('system names are never looked up as a workspace address', async () => {
    for (const sub of ['app', 'learn', 'lmsapi']) {
      const res = await http().post('/api/v1/auth/central-login').set('Host', `${sub}.localtest.me`).send({ email: 'x@y.test', password: 'Wrong@12345' });
      expect(res.body.code).not.toBe('TENANT_NOT_FOUND'); // treated as central, not "no workspace here"
    }
  });

  it('the System group in the table matches the list in code', async () => {
    const rows: Array<{ name: string }> = await ds.query(`SELECT name FROM public.reserved_names WHERE name_group = 'system'`);
    // SYSTEM_NAMES (routing + reserved) plus the reserved-only lists (migrations 1860000000000, 1870000000000).
    expect(rows.map((r) => r.name).sort()).toEqual([...SYSTEM_NAMES, ...EXTRA_RESERVED_NAMES, ...TECH_RESERVED_NAMES].sort());
  });
});
