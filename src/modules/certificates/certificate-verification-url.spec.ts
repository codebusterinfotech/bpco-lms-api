// src/modules/certificates/certificate-verification-url.spec.ts
import { certificateVerificationUrl } from './certificate-issuer.service';

describe('certificateVerificationUrl (verify link printed on certificates)', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    delete process.env.CERT_VERIFY_BASE_URL;
    delete process.env.CENTRAL_APP_URL;
    delete process.env.TENANT_APP_DOMAIN;
  });
  afterAll(() => { process.env = saved; });

  it('points to the verify page on app., never the marketing site, when nothing is set', () => {
    expect(certificateVerificationUrl('CERT-X-2026-000001')).toBe('https://app.elevityhub.com/verify/CERT-X-2026-000001');
  });

  it('follows the environment domain (DEV)', () => {
    process.env.TENANT_APP_DOMAIN = 'dev.elevityhub.com';
    expect(certificateVerificationUrl('CERT-X-2026-000001')).toBe('https://app.dev.elevityhub.com/verify/CERT-X-2026-000001');
  });

  it('follows CENTRAL_APP_URL (local dev)', () => {
    process.env.CENTRAL_APP_URL = 'http://app.localtest.me:4200/';
    expect(certificateVerificationUrl('CERT-X-2026-000001')).toBe('http://app.localtest.me:4200/verify/CERT-X-2026-000001');
  });

  it('CERT_VERIFY_BASE_URL still wins when set', () => {
    process.env.CENTRAL_APP_URL = 'http://app.localtest.me:4200';
    process.env.CERT_VERIFY_BASE_URL = 'https://verify.example.com/';
    expect(certificateVerificationUrl('CERT-X-2026-000001')).toBe('https://verify.example.com/verify/CERT-X-2026-000001');
  });
});
