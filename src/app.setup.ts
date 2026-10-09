// src/app.setup.ts
//
// Shared HTTP setup for the Nest app. Used by main.ts and by the e2e tests, so
// tests exercise exactly the same middleware, pipes, filters and prefix as
// production.
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { join } from 'path';
import { mkdirSync } from 'fs';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';

/** Local upload root for the dev media pipeline (replaced by Bunny/Spaces later). */
export const UPLOAD_ROOT = join(process.cwd(), 'uploads');

export function configureApp(app: NestExpressApplication): void {
  // Raise JSON body limit so inline (data-URL) cover images fit until the
  // media-upload pipeline moves binaries to CDN storage. Default is ~100 KB.
  app.useBodyParser('json', { limit: '12mb' });
  app.useBodyParser('urlencoded', { limit: '12mb', extended: true });

  // Serve locally-uploaded media at /uploads/* — local dev fallback only (no
  // checks), never in production (BP-1.10).
  if (process.env.NODE_ENV !== 'production') {
    mkdirSync(UPLOAD_ROOT, { recursive: true });
    app.useStaticAssets(UPLOAD_ROOT, { prefix: '/uploads/' });
  }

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
}
