// src/database/seeds/seed-tenant.ts
//
// Idempotent tenant seed — provisions a workspace + first admin if it doesn't
// already exist. Compiled into dist (via nest build), so it runs on a prod
// server with production deps only:
//
//   node dist/database/seeds/seed-tenant.js            # uses env / defaults
//   SEED_TENANT_SUBDOMAIN=dev node dist/database/seeds/seed-tenant.js
//
// Locally (ts-node):  npm run seed:tenant -- dev
//
// Config (env, with CLI arg fallback for subdomain):
//   SEED_TENANT_SUBDOMAIN        default: 'dev'
//   SEED_TENANT_NAME             default: '<Subdomain> Workspace'
//   SEED_TENANT_ADMIN_EMAIL      default: 'admin@<subdomain>.test'
//   SEED_TENANT_ADMIN_PASSWORD   default: 'Admin@12345'
import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import { TenantProvisioningService } from '../provisioning/tenant-provisioning.service';

async function run(): Promise<void> {
  const subdomain = (
    process.env.SEED_TENANT_SUBDOMAIN ||
    process.argv[2] ||
    'dev'
  ).toLowerCase();
  const adminEmail =
    process.env.SEED_TENANT_ADMIN_EMAIL || `admin@${subdomain}.test`;
  const adminPassword = process.env.SEED_TENANT_ADMIN_PASSWORD || 'Admin@12345';
  const name =
    process.env.SEED_TENANT_NAME ||
    `${subdomain[0].toUpperCase()}${subdomain.slice(1)} Workspace`;

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const ds = app.get(DataSource);
    const existing: unknown[] = await ds.query(
      'SELECT 1 FROM public.tenants WHERE subdomain = $1 LIMIT 1',
      [subdomain],
    );
    if (existing.length > 0) {
      console.log(`ℹ️  Tenant '${subdomain}' already exists — skipping.`);
      return;
    }

    const provisioning = app.get(TenantProvisioningService);
    const passwordHash = await bcrypt.hash(adminPassword, 10);
    const tenant = await provisioning.provision({
      subdomain,
      name,
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: adminEmail,
      firstAdminName: 'Admin User',
      firstAdminPasswordHash: passwordHash,
    });

    console.log(
      `✅ Seeded tenant '${tenant.subdomain}' (schema ${tenant.schemaName}); admin ${adminEmail}`,
    );
  } finally {
    await app.close();
  }
}

run().catch((err) => {
  console.error('❌ seed-tenant failed:', err);
  process.exit(1);
});
