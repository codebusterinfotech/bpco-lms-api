// Certificate reissue and revoke record who did it (GL-40). The person comes from the
// request context, which AuditService reads; here we check the row each action writes.
import { CertificateIssuerService } from './certificate-issuer.service';

const cert = {
  id: 'c1', certificate_id_text: 'CERT-1', user_id: 'u1', course_id: 'k1', status: 'issued', storage_path: 'p',
  learner_name_snapshot: 'Asha', course_title_snapshot: 'Safety', expires_at: null,
};

function build() {
  const logWith = jest.fn();
  const query = jest.fn(async (sql: string) => {
    if (/current_schema/.test(sql)) return [{ s: 'tenant_x' }];
    if (/FROM certificates/.test(sql)) return [cert];
    if (/FROM certificate_templates/.test(sql)) return [{ id: 't1', version: 1, title: 'T', default_signatory_id: 's1' }];
    if (/FROM courses/.test(sql)) return [{ title: 'Safety' }];
    if (/FROM users/.test(sql)) return [{ name: 'Asha', designation: null }];
    return [];
  });
  const tenantDb = { runInTenant: (fn: (m: unknown) => unknown) => fn({ query }) };
  const pdf = { remove: jest.fn(), previewPath: () => 'x' };
  const issuer = new CertificateIssuerService(tenantDb as never, { create: jest.fn() } as never, {} as never, pdf as never, { logWith } as never, {} as never);
  const internals = issuer as unknown as Record<string, unknown>;
  internals.resolveSignatory = jest.fn(async () => ({ id: 's1', full_name: 'Vivek', designation: 'Director', signature_storage_key: null }));
  internals.renderAndStore = jest.fn();
  internals.syncIndex = jest.fn();
  internals.toRow = jest.fn();
  return { issuer, logWith };
}

describe('Certificate audit rows', () => {
  it('reissue writes who, which certificate and why', async () => {
    const { issuer, logWith } = build();
    await issuer.reissue('CERT-1', { reason: 'Name was wrong' });
    expect(logWith).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'certificate.reissued', category: 'certificate', entityId: 'c1', entityLabel: 'CERT-1',
      details: { reason: 'Name was wrong', learner: 'Asha', course: 'Safety' },
    }));
  });

  it('revoke writes which certificate and why', async () => {
    const { issuer, logWith } = build();
    await issuer.revoke('CERT-1', { reason: 'Issued by mistake' }, 'admin-1');
    expect(logWith).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'certificate.revoked', category: 'certificate', entityId: 'c1', entityLabel: 'CERT-1',
      details: { reason: 'Issued by mistake', learner: 'Asha', course: 'Safety' },
    }));
  });
});
