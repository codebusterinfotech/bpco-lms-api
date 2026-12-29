// src/main.ts
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { ssoTestPage } from './common/sso';
import { displayName } from './common/brand';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Keep the raw request body: internal calls are signed over its exact bytes (BP-2.1).
    rawBody: true,
    // 'debug' only outside production — it carries the mail/invite tracing.
    logger:
      process.env.NODE_ENV === 'production'
        ? ['error', 'warn', 'log']
        : ['error', 'warn', 'log', 'debug'],
    bodyParser: true,
  });

  // Body limits, static uploads, proxy trust, helmet, cookies, CORS, pipes,
  // exception filter and the api/v1 prefix (shared with the e2e tests).
  configureApp(app);

  // Swagger
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle(`${displayName()} API`)
      .setVersion('1.0')
      .addBearerAuth()
      .addCookieAuth('elevity_auth')
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`API listening on port ${port}`);
  // SW26: said at every start, so the test page is not left on by mistake.
  if (ssoTestPage()) {
    console.warn('SSO test page is ON (SSO_TEST_PAGE=true): whoever has its access code (SSO_TEST_CODE) can sign in as any learner on <learner site>/sso-test. Keep it off on a site in real use.');
  }
}
bootstrap();
