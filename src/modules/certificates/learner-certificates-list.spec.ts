// OP114: the learner certificate list carries the signatory (from the stored record)
// and a preview version, so the details page matches the verify page and the image.
import { LearnerCertificatesService } from './learner-certificates.service';

const row = (over: Record<string, unknown> = {}) => ({
  certificate_id_text: 'CERT-ACME-2026-KEM8QXG6', course_id: 'c1', course_title_snapshot: 'Workplace Safety Basics',
  issued_at: '2026-11-03T07:08:29Z', expires_at: null, storage_path: 'certificates/CERT-ACME-2026-KEM8QXG6.pdf',
  reissue_count: 2, signatory_name: 'test', signatory_title: 'testtt', eff_status: 'active', ...over,
});

function service(rows: unknown[]) {
  const query = jest.fn().mockResolvedValueOnce(rows).mockResolvedValueOnce([{ st: 'active', n: rows.length }]);
  const tenantDb = { runInTenant: (fn: (m: unknown) => unknown) => fn({ query }) };
  const issuer = { verificationUrl: (id: string) => `https://acme.elevityhub.com/verify/${id}` };
  return { svc: new LearnerCertificatesService(tenantDb as never, {} as never, issuer as never), query };
}

describe('Learner certificate list (OP114)', () => {
  it('OP114: returns the signatory and the preview version; the SQL reads the stored signatory record first', async () => {
    const { svc, query } = service([row()]);
    const res = await svc.list('u1', {});
    expect(res.certificates[0]).toMatchObject({
      certificate_id_text: 'CERT-ACME-2026-KEM8QXG6', signatory_name: 'test', signatory_title: 'testtt', preview_version: 2,
    });
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toContain(`COALESCE(signatory_snapshot->>'full_name', signatory_name) signatory_name`);
    expect(sql).toContain(`COALESCE(signatory_snapshot->>'designation', signatory_title) signatory_title`);
  });

  it('OP114: no signatory on the certificate gives null, not "undefined"', async () => {
    const { svc } = service([row({ signatory_name: null, signatory_title: null, reissue_count: null })]);
    const c = (await svc.list('u1', {})).certificates[0];
    expect(c.signatory_name).toBeNull();
    expect(c.signatory_title).toBeNull();
    expect(c.preview_version).toBe(0);
  });
});
