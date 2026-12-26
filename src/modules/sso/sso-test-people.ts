// src/modules/sso/sso-test-people.ts
//
// SW26 (client copy): makes the test people of the SSO test page, one for each designation.
//
//   npm run sso:test-people            # ts-node (local)
//   npm run sso:test-people:prod       # node dist/... (on the server, in the release folder)
//
// The workspace is SINGLE_WORKSPACE; another one can be named as the first argument.
// It does nothing unless the test page is switched on (SSO_ENC_KEY and SSO_TEST_PAGE=true).
// Safe to run again: it only adds people for designations that have none.
import 'reflect-metadata';
import * as dotenv from 'dotenv';
dotenv.config();

import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../../app.module';
import { requestContext } from '../../common/context/async-context';
import { ssoTestPage } from '../../common/sso';
import { SsoTestService } from './sso-test.service';

async function run(): Promise<void> {
  const subdomain = (process.argv[2] || process.env.SINGLE_WORKSPACE || '').trim().toLowerCase();
  if (!subdomain) throw new Error('Name the workspace: set SINGLE_WORKSPACE or give it as the first argument.');
  if (!ssoTestPage()) throw new Error('The SSO test page is off (it needs SSO_ENC_KEY and SSO_TEST_PAGE=true). Nothing was made.');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const [tenant]: Array<{ id: string; schema_name: string }> = await app
      .get(DataSource)
      .query(`SELECT id, schema_name FROM public.tenants WHERE subdomain = $1 AND deleted_at IS NULL`, [subdomain]);
    if (!tenant) throw new Error(`No workspace named "${subdomain}".`);
    const result = await requestContext.run(
      { requestId: 'sso-test-people', tenantId: tenant.id, tenantSchema: tenant.schema_name, subdomain },
      () => app.get(SsoTestService).ensurePeople(),
    );
    console.log(`SSO test people in "${subdomain}": ${result.made} made, ${result.kept} already there.`);
  } finally {
    await app.close();
  }
}

run().catch((err) => {
  console.error(`sso-test-people failed: ${(err as Error).message ?? err}`);
  process.exit(1);
});
