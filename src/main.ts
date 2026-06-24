// src/main.ts
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log'],
    bodyParser: true,
  });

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
