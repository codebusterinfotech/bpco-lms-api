// test/e2e/certificate-id.e2e-spec.ts
//
// SEC49: new certificate IDs end in a random 8-character code, unique by the database,
// so the public verify page can no longer be counted through. Old IDs still verify.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { TenantDataSourceService } from '../../src/database/tenant-data-source.factory';
import { CertificateIdService } from '../../src/modules/certificates/certificate-id.service';
import { createTestApp, hostFor } from './helpers';

const NEW_ID = /^CERT-[A-Z0-9]{3,6}-\d{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;

describe('Certificate IDs cannot be guessed (SEC49)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SCHEMA = 'tenant_certidco';
  const next = () => app.get(TenantDataSourceService).runInSchema(SCHEMA, (m) => app.get(CertificateIdService).next(m));
  const indexed = async (id: string) =>
    (await ds.query(`SELECT tenant_schema FROM public.certificate_verification_index WHERE certificate_id_text = $1`, [id]))[0]?.tenant_schema;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: 'certidco',
      name: 'Cert ID Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: 'admin@certidco.test',
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('CI-01 a new ID ends in a random code, is claimed for this workspace, and no two are the same', async () => {
    const ids = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = await next();
      expect(id).toMatch(NEW_ID);
      ids.add(id);
    }
    expect(ids.size).toBe(200);
    expect(await indexed([...ids][0])).toBe(SCHEMA);
  });

  it('CI-02 a code that is already taken is drawn again, never reused', async () => {
    const taken = await next();
    const code = taken.split('-').pop()!;
    jest
      .spyOn(CertificateIdService.prototype as unknown as { randomCode: () => string }, 'randomCode')
      .mockReturnValueOnce(code)
      .mockReturnValueOnce('KQ7M2XHA');
    const id = await next();
    expect(id.endsWith('-KQ7M2XHA')).toBe(true);
    expect(id).not.toBe(taken);
  });

  it('CI-03 the verify page reads both the new and the old form, and refuses anything else', async () => {
    const data = (id: string) => request(app.getHttpServer()).get(`/api/v1/verify/${id}/data`).set('Host', hostFor('certidco'));
    expect((await data('CERT-NOSUCH-2026-K7Q9M2XH').expect(404)).body.kind).toBe('missing');
    expect((await data('CERT-NOSUCH-2026-000001').expect(404)).body.kind).toBe('missing');
    for (const bad of ['CERT-NOSUCH-2026-K7Q9M2X0', 'CERT-NOSUCH-2026-12345', 'not-a-cert']) {
      expect((await data(bad).expect(400)).body.kind).toBe('bad');
    }
  });
});
