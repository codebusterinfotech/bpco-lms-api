// OP88: the "certificates are waiting" admin email goes in the background. When the app
// closes, it must wait for that email to finish, so the send is never cut off by the
// database closing (and never logs after the app, or a Jest run, has ended).
import { CertificateRequestsService } from './certificate-requests.service';

function build() {
  let releaseLookup!: () => void;
  const lookup = new Promise<void>((r) => (releaseLookup = r));
  const identities = {
    workspaceAdminEmails: jest.fn(async () => {
      await lookup;
      return ['admin@x.test'];
    }),
  };
  const mail = { send: jest.fn(async () => true) };
  const query = jest.fn(async (sql: string) => {
    if (/UPDATE public\.tenants SET certificates_waiting_notified_at = now\(\)/.test(sql)) {
      return [[{ name: 'Acme', subdomain: 'acme', schema_name: 'tenant_acme' }], 1];
    }
    return [];
  });
  const service = new CertificateRequestsService({} as never, identities as never, mail as never);
  return { service, query, mail, releaseLookup };
}

describe('Certificate waiting email on app close (OP88)', () => {
  it('OP88-01 app close waits for a background admin email still being sent', async () => {
    const { service, query, mail, releaseLookup } = build();
    await service.record({ query } as never, 'e1', { status: 'waiting', reason: 'no_signatory' });
    expect(mail.send).not.toHaveBeenCalled(); // still looking up the admins

    let closed = false;
    const closing = service.onModuleDestroy().then(() => (closed = true));
    await new Promise((r) => setImmediate(r));
    expect(closed).toBe(false); // close is waiting for the email

    releaseLookup();
    await closing;
    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(mail.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'admin@x.test' }));
  });

  it('OP88-02 app close returns at once when no email is being sent', async () => {
    const { service } = build();
    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
  });
});
