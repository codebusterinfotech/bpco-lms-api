// test/e2e/certificate-notice-mandatory.e2e-spec.ts
//
// Found in the DEV session 2026-11-05: on DEV "Certificate issued" was not mandatory in the
// catalog (it is in sql/seeds.sql), so an admin could switch it off. A migration sets it mandatory
// in every environment (user 2a).
import { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { CertificateNoticeMandatory1910000000000 } from '../../src/database/migrations/public/1910000000000-certificate-notice-mandatory';
import { createTestApp } from './helpers';

describe('"Certificate issued" is always mandatory', () => {
  let app: NestExpressApplication;
  let ds: DataSource;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
  });

  afterAll(async () => {
    await ds.query(`UPDATE public.notification_event_types SET is_mandatory = true WHERE event_key = 'certificate_issued'`);
    await app.close();
  });

  it('M-01 the migration makes it mandatory even where it was not', async () => {
    await ds.query(`UPDATE public.notification_event_types SET is_mandatory = false WHERE event_key = 'certificate_issued'`);
    const runner = ds.createQueryRunner();
    try {
      await new CertificateNoticeMandatory1910000000000().up(runner);
    } finally {
      await runner.release();
    }
    const [row] = await ds.query(`SELECT is_mandatory FROM public.notification_event_types WHERE event_key = 'certificate_issued'`);
    expect(row.is_mandatory).toBe(true);
  });
});
