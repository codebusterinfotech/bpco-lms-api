// src/main.ts
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { join } from 'path';
import { mkdirSync } from 'fs';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';

/** Local upload root for the dev media pipeline (replaced by Bunny/Spaces later). */
export const UPLOAD_ROOT = join(process.cwd(), 'uploads');

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // 'debug' only outside production — it carries the mail/invite tracing.
    logger:
      process.env.NODE_ENV === 'production'
        ? ['error', 'warn', 'log']
        : ['error', 'warn', 'log', 'debug'],
    bodyParser: true,
  });

  // Raise JSON body limit so inline (data-URL) cover images fit until the
  // media-upload pipeline moves binaries to CDN storage. Default is ~100 KB.
  app.useBodyParser('json', { limit: '12mb' });
  app.useBodyParser('urlencoded', { limit: '12mb', extended: true });

  // Serve locally-uploaded media (videos, etc.) at /uploads/* (dev media pipeline).
  mkdirSync(UPLOAD_ROOT, { recursive: true });
  app.useStaticAssets(UPLOAD_ROOT, { prefix: '/uploads/' });

  // Trust the reverse proxy (Nginx) so req.ip, req.protocol are correct
  app.set('trust proxy', 1);

  // Security
  app.use(
    helmet({
      contentSecurityPolicy: false, // CSP defined in Nginx; double-CSP causes issues
    }),
  );
  app.use(cookieParser(process.env.COOKIE_SECRET));

  // CORS — only needed for cross-subdomain (elevityhub.com → acme.elevityhub.com)
  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true); // mobile apps, curl, etc.
      const allowed =
        /^https:\/\/([a-z0-9-]+\.)?elevityhub\.com$/.test(origin) ||
        /^http:\/\/([a-z0-9-]+\.)?localtest\.me(:\d+)?$/.test(origin); // local dev
      callback(null, allowed);
    },
    credentials: true,
  });

  // Global pipes
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // Global exception filter
  app.useGlobalFilters(new GlobalExceptionFilter());

  // Global prefix: every endpoint is /api/v1/...
  app.setGlobalPrefix('api/v1');

  // Swagger
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('Elevity Hub API')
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
}
bootstrap();
