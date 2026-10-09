// test/e2e/workspace-names.e2e-spec.ts
//
// BP-1.9 / DEC-14: workspace naming rules owned by the LMS. Covers
// docs/design/BP-1.9-naming-rules.md §5.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp } from './helpers';
import { SYSTEM_NAMES } from '../../src/common/workspace-names';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';

describe('Workspace names (BP-1.9)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;

  const http = () => request(app.getHttpServer());
  const sa = (method: 'get' | 'post' | 'delete', url: string) =>
    http()[method](`/api/v1/superadmin${url}`).set('Host', 'localhost').set('X-Superadmin-Token', 'test-superadmin-token');
  const check = async (name: string) => (await sa('get', `/names/check?name=${encodeURIComponent(name)}`).expect(200)).body;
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
    for (const name of ['app', 'learn', 'lmsapi', 'superadmin', 'elevityhub', 'codebuster', 'google', 'razorpay']) {
      const res = await check(name);
      expect(res).toMatchObject({ ok: false, code: 'RESERVED' });
      expect(res.message).toBe('This name is reserved. If you need it, email us at tech@elevityhub.com.');
    }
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

  it('super admin: add and remove abuse words (audited); system and brand words are protected', async () => {
    await sa('post', '/reserved-names').send({ name: 'scamco', group: 'abuse', note: 'phishing' }).expect(201);
    expect(await check('scamco')).toMatchObject({ code: 'RESERVED' });
    await sa('post', '/reserved-names').send({ name: 'scamco', group: 'abuse' }).expect(409);
    await sa('post', '/reserved-names').send({ name: 'newsys', group: 'system' }).expect(400); // system lives in code

    await sa('delete', '/reserved-names/scamco').expect(200);
    expect(await check('scamco')).toEqual({ ok: true, name: 'scamco' });
    expect((await sa('delete', '/reserved-names/app').expect(409)).body.code).toBe('RESERVED_NAME_PROTECTED');
    expect((await sa('delete', '/reserved-names/elevity').expect(409)).body.code).toBe('RESERVED_NAME_PROTECTED');

    const audits = await ds.query(
      `SELECT action, details FROM public.platform_audit_logs WHERE action LIKE 'reserved_name.%' ORDER BY created_at`,
    );
    expect(audits.map((a: { action: string }) => a.action)).toEqual(['reserved_name.added', 'reserved_name.removed']);

    const list = (await sa('get', '/reserved-names').expect(200)).body;
    expect(list.brand.map((r: { name: string }) => r.name)).toContain('elevityhub');
  });

  it('system names are never looked up as a workspace address', async () => {
    for (const sub of ['app', 'learn', 'lmsapi']) {
      const res = await http().post('/api/v1/auth/central-login').set('Host', `${sub}.localtest.me`).send({ email: 'x@y.test', password: 'Wrong@12345' });
      expect(res.body.code).not.toBe('TENANT_NOT_FOUND'); // treated as central, not "no workspace here"
    }
  });

  it('the System group in the table matches the list in code', async () => {
    const rows: Array<{ name: string }> = await ds.query(`SELECT name FROM public.reserved_names WHERE name_group = 'system' ORDER BY name`);
    expect(rows.map((r) => r.name)).toEqual([...SYSTEM_NAMES].sort());
  });
});
