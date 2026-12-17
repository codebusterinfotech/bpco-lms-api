// test/e2e/verify-html-removed-op35.e2e-spec.ts
//
// OP35: the API's own server-rendered verify page (GET /api/v1/verify/:certId, HTML) was linked
// from nowhere: certificates print the learner app's /verify/<id> page, which uses only the
// /data and /preview.png endpoints. The HTML page is removed; /data keeps working.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { createTestApp, hostFor } from './helpers';

describe('API verify HTML page removed (OP35)', () => {
  let app: NestExpressApplication;
  const SUB = 'opverhtml';
  // Well-formed (passes the certificate id format) but not issued.
  const CERT = 'CERT-OPV-2026-ABCDEFGH';

  const get = (url: string) => request(app.getHttpServer()).get(url).set('Host', hostFor(SUB));

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Verify Html Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: 'admin@opverhtml.test',
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('OP35-E1 /api/v1/verify/<id> no longer serves an HTML page: plain JSON 404', async () => {
    const res = await get(`/api/v1/verify/${CERT}`).expect(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.text).not.toMatch(/<html|Verify certificate/i);
  });

  it('OP35-E2 the learner page endpoint /data still answers for the same id', async () => {
    const res = await get(`/api/v1/verify/${CERT}/data`).expect(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toMatchObject({ kind: 'missing', cert_id: CERT, details: null });
  });
});
