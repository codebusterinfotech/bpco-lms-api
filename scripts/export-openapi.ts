// scripts/export-openapi.ts
//
// Emit openapi.json for the UI repos' client generators (admin/learner
// `openapi:generate`). Mirrors the Swagger setup in src/main.ts but writes the
// document to disk instead of serving Swagger UI.
//
//   npm run openapi:export        # → ./openapi.json
//
// Boots the Nest application context (so all controllers/DTOs are registered),
// which connects to the DB/Redis — run it with the dev infra up, same as the
// seeds.
import 'reflect-metadata';
import 'dotenv/config';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../src/app.module';

async function run(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn'],
  });
  app.setGlobalPrefix('api/v1');

  const config = new DocumentBuilder()
    .setTitle('Elevity Hub API')
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth('elevity_auth')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  const outPath = join(process.cwd(), 'openapi.json');
  writeFileSync(outPath, JSON.stringify(document, null, 2));
  console.log(`✅ Wrote ${outPath}`);

  await app.close();
}

run().catch((err) => {
  console.error('❌ openapi:export failed:', err);
  process.exit(1);
});
