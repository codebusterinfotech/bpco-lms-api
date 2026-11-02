// test/e2e/user-deactivation.e2e-spec.ts
//
// SEC45: bulk Deactivate and Activate run the same steps as the single buttons, and an
// invite link only turns an invited person into a member. Written as the attack: a person
// deactivated in bulk tries their old invite link.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Bulk deactivate and activate match the single actions (SEC45)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'deactco';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@deactco.test', password: 'Admin@12345' };
  const sentMail: MailMessage[] = [];
  let cookie = '';
  let adminId = '';
  let n = 0;

  const http = () => request(app.getHttpServer());
  const post = (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const bulk = (action: string, user_ids: string[]) => post('/api/v1/users/bulk-action', { action, user_ids }).expect(200);
  const reasons = (res: request.Response) => (res.body.skipped_details as Array<{ reason: string }>).map((s) => s.reason);
  const status = async (id: string) => (await ds.query(`SELECT status FROM "${SCHEMA}".users WHERE id = $1`, [id]))[0]?.status;
  const directoryStatus = async (id: string) =>
    (await ds.query(`SELECT status FROM public.user_directory WHERE tenant_user_id = $1`, [id]))[0]?.status;

  /** Invites a new person (no password), returning their id and the token from the invite email. */
  const invite = async () => {
    const email = `person${++n}@deactco.test`;
    const made = await post('/api/v1/users', { email, name: `Person ${n}`, roles: ['learner'] }).expect(201);
    const msg = [...sentMail].reverse().find((m) => m.to === email && /token=/.test(m.text));
    return { id: made.body.id as string, token: msg!.text.match(/token=([A-Za-z0-9_-]+)/)![1] };
  };
  const accept = (token: string) =>
    http().post(`/api/v1/invites/${token}/accept`).set('Host', hostFor(SUB)).send({ password: 'Chosen@12345' });

  beforeAll(async () => {
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Deact Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const login = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    cookie = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
    adminId = (await ds.query(`SELECT id FROM "${SCHEMA}".users LIMIT 1`))[0].id;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('D-01 a person deactivated in bulk cannot come back through their old invite link', async () => {
    const p = await invite();
    await bulk('deactivate', [p.id]);
    const res = await accept(p.token);
    expect([400, 410]).toContain(res.status); // the link was cancelled with the deactivation
    expect(await status(p.id)).toBe('deactivated');
  });

  it('D-05 even with a link left open, an invite only works for a person still invited', async () => {
    // As the old bulk path left it: deactivated, invite link not cancelled.
    const p = await invite();
    await ds.query(`UPDATE "${SCHEMA}".users SET status = 'deactivated' WHERE id = $1`, [p.id]);
    for (const res of [await accept(p.token), await http().get(`/api/v1/invites/${p.token}`).set('Host', hostFor(SUB))]) {
      expect(res.status).toBe(400);
      expect(res.body.code ?? res.body.error?.code).toBe('INVITE_TOKEN_INVALID');
    }
    expect(await status(p.id)).toBe('deactivated');
  });

  it('D-02 bulk deactivate does what the single one does: directory, open invites', async () => {
    const p = await invite();
    await bulk('deactivate', [p.id]);
    expect(await directoryStatus(p.id)).toBe('deactivated');
    const open = await ds.query(
      `SELECT count(*)::int AS c FROM "${SCHEMA}".invite_tokens WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL`,
      [p.id],
    );
    expect(open[0].c).toBe(0);
  });

  it('D-03 bulk deactivate never removes the last admin', async () => {
    const res = await bulk('deactivate', [adminId]);
    expect(reasons(res)).toEqual(['last_tenant_admin']);
    expect(await status(adminId)).toBe('active');
  });

  it('D-04 bulk activate brings back a deactivated person fully, and never activates an invited one', async () => {
    const invited = await invite();
    const gone = await invite();
    await accept(gone.token).expect((r) => expect([200, 201]).toContain(r.status));
    await bulk('deactivate', [gone.id]);

    const res = await bulk('activate', [invited.id, gone.id]);
    expect(reasons(res)).toEqual(['not_deactivated']);
    expect(await status(invited.id)).toBe('pending_invite');
    expect(await status(gone.id)).toBe('active');
    expect(await directoryStatus(gone.id)).toBe('active');
    // The invited person still joins the normal way.
    await accept(invited.token).expect((r) => expect([200, 201]).toContain(r.status));
  });
});
