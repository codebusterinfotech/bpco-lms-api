// scripts/e2e-seed.ts
//
// Builds a fresh database for the FRONTEND browser tests (learner + admin
// Playwright suites run against this real API). Refuses any database whose
// name does not end in "_e2e".
//
//   DATABASE_NAME=elevity_hub_e2e npm run e2e:seed
//
// Writes the test data (hosts, users, passwords, invite tokens) as JSON to
// E2E_FIXTURES_OUT (default ./e2e-fixtures.json) for the test suites to read.
import 'reflect-metadata';
import * as dotenv from 'dotenv';
dotenv.config();

import { execSync } from 'child_process';
import { createHash, randomBytes } from 'crypto';
import { writeFileSync } from 'fs';
import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { emailHash, encryptEmail } from '../src/common/crypto/email-crypto';
import { IdentityService } from '../src/database/identity/identity.service';
import { TenantProvisioningService } from '../src/database/provisioning/tenant-provisioning.service';

const DB = process.env.DATABASE_NAME ?? '';
const OUT = process.env.E2E_FIXTURES_OUT ?? './e2e-fixtures.json';

const FIXTURES = {
  tenant: 'e2eco',
  other: 'e2eother',
  users: {
    admin: { email: 'admin@e2eco.test', password: 'Admin@12345' },
    plain: { email: 'plain@e2eco.test', password: 'Plain@12345' },
    twofa: { email: 'twofa@e2eco.test', password: 'TwoFa@12345' },
    otherAdmin: { email: 'admin@e2eother.test', password: 'Other@12345' },
    newbie: { email: 'newbie@e2eco.test', password: 'Newbie@12345' },
    // Learner in both e2eco and e2eother (BP-2.3: picker, last workspace, switch).
    multi: { email: 'multi@e2e.test', password: 'Multi@12345' },
    // Admin in e2eco and learner in e2eother (BP-2.3: "Switch workspace" in the admin app).
    multiAdmin: { email: 'multi.admin@e2e.test', password: 'MultiAdmin@12345' },
  },
  invites: { existing: '', fresh: '', admin: '' },
};

function run(cmd: string): void {
  execSync(cmd, { stdio: 'inherit', env: { ...process.env, TS_NODE_TRANSPILE_ONLY: 'true' } });
}

async function resetDatabase(): Promise<void> {
  const admin = new Client({
    host: process.env.DATABASE_HOST,
    port: parseInt(process.env.DATABASE_PORT || '5432', 10),
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    database: 'postgres',
  });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${DB}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${DB}"`);
  } finally {
    await admin.end();
  }
}

async function main(): Promise<void> {
  if (!DB.endsWith('_e2e')) throw new Error(`Refusing to reset "${DB}": DATABASE_NAME must end in _e2e`);

  await resetDatabase();
  run('node -r ts-node/register src/database/run-migrations.ts');
  run('node -r ts-node/register src/database/seeds/run-initial-seeds.ts');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const ds = app.get(DataSource);
    const identities = app.get(IdentityService);
    const provisioning = app.get(TenantProvisioningService);
    const hash = (pw: string) => bcrypt.hash(pw, 10);
    const u = FIXTURES.users;

    const main = await provisioning.provision({
      subdomain: FIXTURES.tenant,
      name: 'E2E Co',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: u.admin.email,
      firstAdminName: 'E2E Admin',
      firstAdminPasswordHash: await hash(u.admin.password),
    });
    const other = await provisioning.provision({
      subdomain: FIXTURES.other,
      name: 'E2E Other',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: u.otherAdmin.email,
      firstAdminName: 'Other Admin',
      firstAdminPasswordHash: await hash(u.otherAdmin.password),
    });
    // LF82: every course needs a category; specs (also instructors, who cannot create one) use this.
    for (const sub of [FIXTURES.tenant, FIXTURES.other])
      await ds.query(`INSERT INTO "tenant_${sub}".course_categories (name) VALUES ('Test category') ON CONFLICT (name) DO NOTHING`);

    /** Adds a membership (default e2eco); password only used for a brand-new login. */
    const addMember = async (
      email: string,
      password: string | null,
      status: 'active' | 'pending_invite',
      ws: { sub: string; id: string } = { sub: FIXTURES.tenant, id: main.id },
    ) => {
      const { identity } = await identities.findOrCreate(ds.manager, email, password ? await hash(password) : null);
      const [row] = await ds.query(
        `INSERT INTO "tenant_${ws.sub}".users (email_hash, email_enc, name, status, identity_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [emailHash(email), encryptEmail(email), email.split('@')[0], status, identity.id],
      );
      await ds.query(`INSERT INTO "tenant_${ws.sub}".user_roles (user_id, role) VALUES ($1, 'learner')`, [row.id]);
      await ds.query(
        `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [emailHash(email), encryptEmail(email), ws.id, row.id, status, identity.id],
      );
      return row.id as string;
    };

    /** Same storage as UsersAdminService.issueInviteToken: SHA-256 lookup + bcrypt hash. */
    const [adminRow] = await ds.query(`SELECT id FROM "tenant_${FIXTURES.tenant}".users WHERE email_hash = $1`, [
      emailHash(u.admin.email),
    ]);
    const invite = async (userId: string): Promise<string> => {
      const raw = randomBytes(48).toString('hex');
      await ds.query(
        `INSERT INTO "tenant_${FIXTURES.tenant}".invite_tokens (user_id, token_hash, token_lookup_hash, expires_at, created_by)
         VALUES ($1, $2, $3, now() + interval '7 days', $4)`,
        [userId, await bcrypt.hash(raw, 10), createHash('sha256').update(raw).digest('hex'), adminRow.id],
      );
      return raw;
    };

    await addMember(u.plain.email, u.plain.password, 'active');
    await addMember(u.twofa.email, u.twofa.password, 'active');
    await addMember(u.multi.email, u.multi.password, 'active');
    await addMember(u.multi.email, u.multi.password, 'active', { sub: FIXTURES.other, id: other.id });
    const multiAdminId = await addMember(u.multiAdmin.email, u.multiAdmin.password, 'active');
    await ds.query(`INSERT INTO "tenant_${FIXTURES.tenant}".user_roles (user_id, role) VALUES ($1, 'tenant_admin')`, [multiAdminId]);
    await addMember(u.multiAdmin.email, u.multiAdmin.password, 'active', { sub: FIXTURES.other, id: other.id });
    FIXTURES.invites.existing = await invite(await addMember(u.otherAdmin.email, null, 'pending_invite'));
    FIXTURES.invites.fresh = await invite(await addMember(u.newbie.email, null, 'pending_invite'));
    // A new person invited as workspace admin: accepting goes to the admin app (BP-1.11, GL-19).
    const newAdminId = await addMember('new.admin@e2eco.test', null, 'pending_invite');
    await ds.query(`INSERT INTO "tenant_${FIXTURES.tenant}".user_roles (user_id, role) VALUES ($1, 'tenant_admin')`, [newAdminId]);
    FIXTURES.invites.admin = await invite(newAdminId);
  } finally {
    await app.close();
  }

  writeFileSync(OUT, JSON.stringify(FIXTURES, null, 2));
  console.log(`✅ e2e database "${DB}" ready; fixtures written to ${OUT}`);
}

main().catch((err) => {
  console.error('❌ e2e-seed failed:', err);
  process.exit(1);
});
