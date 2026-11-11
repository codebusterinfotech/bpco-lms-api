// src/common/interceptors/limited-upload.interceptor.ts
import { CallHandler, ExecutionContext, Injectable, NestInterceptor, Type, mixin } from '@nestjs/common';
import type { Request, Response } from 'express';
import multer from 'multer';
import { Observable } from 'rxjs';
import { UploadLimitsService } from '../../modules/workspace/upload-limits.service';
import { UploadKind, uploadOptions } from '../upload-limits';

/**
 * LF83: Nest's FileInterceptor fixes the size limit when the app starts. This one
 * reads the live limit (system_config) for each request and still stops a too-big
 * file while it streams in. A multer error is passed on as is, so the global filter
 * answers 400 "This PDF is over the 2 KB limit." (file_too_large / too_many_files).
 * `multiple` = a gallery: field `files`, at most the live "images per upload".
 */
export function LimitedUpload(
  kind: UploadKind,
  opts: { label: string; accept: (mimetype: string) => boolean; typeMessage: string; multiple?: boolean },
): Type<NestInterceptor> {
  @Injectable()
  class LimitedUploadInterceptor implements NestInterceptor {
    constructor(private readonly limits: UploadLimitsService) {}

    async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
      const http = context.switchToHttp();
      const req = http.getRequest<Request>();
      const res = http.getResponse<Response>();
      const maxBytes = await this.limits.bytes(kind);
      const maxFiles = opts.multiple ? await this.limits.galleryFiles() : undefined;
      const upload = multer(uploadOptions({ maxBytes, label: opts.label, accept: opts.accept, typeMessage: opts.typeMessage, maxFiles }));
      const handler = opts.multiple ? upload.array('files', maxFiles) : upload.single('file');
      await new Promise<void>((resolve, reject) => handler(req, res, (err: unknown) => (err ? reject(err) : resolve())));
      return next.handle();
    }
  }
  return mixin(LimitedUploadInterceptor);
}
