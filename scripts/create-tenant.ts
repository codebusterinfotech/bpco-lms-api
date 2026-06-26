// scripts/create-tenant.ts
// Local dev helper: provision a tenant + first admin.
//   npm run create-tenant:dev -- <subdomain> [adminEmail] [adminPassword]
// Defaults: subdomain=acme, email=admin@<subdomain>.test, password=Admin@12345
import 'reflect-metadata';
import * as dotenv from 'dotenv';
dotenv.config();

import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { TenantProvisioningService } from '../src/database/provisioning/tenant-provisioning.service';

async function run(): Promise<void> {
  console.log(process.argv);
  const subdomain = (process.argv[2] || 'acme').toLowerCase();
  const adminEmail = process.argv[3] || `admin@${subdomain}.test`;
  const adminPassword = process.argv[4] || 'Admin@12345';

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const provisioning = app.get(TenantProvisioningService);
    const passwordHash = await bcrypt.hash(adminPassword, 10);

    const tenant = await provisioning.provision({
      subdomain,
      name: `${subdomain[0].toUpperCase()}${subdomain.slice(1)} Corp`,
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: adminEmail,
      firstAdminName: 'Admin User',
      firstAdminPasswordHash: passwordHash,
    });

    console.log('\n✅ Tenant provisioned:');
    console.log(`   id:        ${tenant.id}`);
    console.log(`   subdomain: ${tenant.subdomain}`);
    console.log(`   schema:    ${tenant.schemaName}`);
    console.log(`   admin:     ${adminEmail} / ${adminPassword}`);
    console.log(
      `\n   Try: http://${subdomain}.localtest.me:3000/api/v1/health\n`,
    );
  } finally {
    await app.close();
  }
}

run().catch((err) => {
  console.error('❌ create-tenant failed:', err);
  process.exit(1);
});
