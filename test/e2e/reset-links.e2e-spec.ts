// test/e2e/reset-links.e2e-spec.ts
//
// SEC55: a password reset link ends when the password changes in any way (another link, the
// emailed code, an admin), not only when it is used or after its 60 minutes.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { IdentityService } from '../../src/database/identity/identity.service';
import { createTestApp } from './helpers';

describe('Old reset links after a password change (SEC55)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let identities: IdentityService;
  /** A person whose password was set a minute ago. */
  const person = async (email: string) => {
    const id = (await identities.findOrCreate(ds.manager, email, await bcrypt.hash('Start@12345', 10))).identity.id;
    await ds.query(`UPDATE public.identities SET password_changed_at = now() - interval '1 minute' WHERE id = $1`, [id]);
    return id;
  };
  /** As if the link had been sent a moment before whatever happens next. */
  const earlier = (identityId: string) =>
    ds.query(`UPDATE public.identity_password_reset_tokens SET created_at = now() - interval '5 seconds' WHERE identity_id = $1`, [identityId]);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    identities = app.get(IdentityService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('RL-01 two links: the second one resets the password, the first one is then refused', async () => {
    const id = await person('two-links@sec55.test');
    const first = (await identities.createResetToken(id)).rawToken;
    const second = (await identities.createResetToken(id)).rawToken;
    await earlier(id);
    expect(await identities.consumeResetToken(second)).toBe(id);
    await identities.setPassword(id, await bcrypt.hash('Second@12345', 10), 'password_changed_self');
    expect(await identities.consumeResetToken(first)).toBeNull();
  });

  it('RL-02 a link, then an admin sets the password: the link is refused', async () => {
    const id = await person('admin-set@sec55.test');
    const link = (await identities.createResetToken(id)).rawToken;
    await earlier(id);
    await identities.adminSetPassword(id, await bcrypt.hash('Admin@12345', 10), false);
    expect(await identities.consumeResetToken(link)).toBeNull();
  });

  it('RL-03 a link made after the last password change still works', async () => {
    const id = await person('fresh-link@sec55.test');
    await identities.setPassword(id, await bcrypt.hash('Changed@12345', 10), 'password_changed_self');
    await new Promise((r) => setTimeout(r, 20));
    const link = (await identities.createResetToken(id)).rawToken;
    expect(await identities.consumeResetToken(link)).toBe(id);
  });
});
