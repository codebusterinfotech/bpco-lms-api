// src/app.setup.ts
//
// Shared HTTP setup for the Nest app. Used by main.ts and by the e2e tests, so
// tests exercise exactly the same middleware, pipes, filters and prefix as
// production.
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { join } from 'path';
import { mkdirSync } from 'fs';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';

/** Local upload root for the dev media pipeline (replaced by Bunny/Spaces later). */
export const UPLOAD_ROOT = join(process.cwd(), 'uploads');

/** Methods that change something; only these are checked against the page's address (SEC51). */
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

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

  // SEC51: no CORS. The apps call only their own address (/api/v1) and the move from
  // app. to a workspace is a redirect, so no other address may read answers. Workspace
  // addresses are "same site" to each other, so cookies cannot stop a sibling page from
  // sending a change: one sent from a page on another address is refused here. Calls
  // with no Origin (servers, the internal API) are not from a page and go through.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (!origin || !UNSAFE_METHODS.has(req.method)) return next();
    let from = '';
    try {
      from = new URL(origin).hostname.toLowerCase();
    } catch {
      /* "null" or not a URL: never this site */
    }
    if (from && from === (req.hostname || '').toLowerCase()) return next();
    res.status(403).json({ statusCode: 403, code: 'ORIGIN_NOT_ALLOWED', message: 'This request must come from this site.' });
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
