// src/common/filters/global-exception.filter.ts
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { requestContext } from '../context/async-context';
import { formatBytes, uploadLimitOf } from '../upload-limits';
import { brandText } from '../brand';

/**
 * Normalises every error into the platform's structured envelope:
 *   { statusCode, code, message, details?, requestId }
 * (see CLAUDE.md — API contract conventions).
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const requestId =
      requestContext.getStore()?.requestId ??
      (request.headers['x-request-id'] as string | undefined);

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred.';
    let details: unknown;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const res = exception.getResponse();

      if (typeof res === 'string') {
        message = res;
        code = this.defaultCodeFor(statusCode);
      } else if (typeof res === 'object' && res !== null) {
        const body = res as Record<string, unknown>;
        // Services throw either the flat envelope `{ code, message, details }` or
        // the nested `{ error: { code, message, details } }`; Nest's built-ins use
        // `{ error: 'Not Found' }`. Read the nested object when present so its code
        // and message aren't emitted as a raw object / replaced by the fallback.
        const nested =
          typeof body.error === 'object' && body.error !== null
            ? (body.error as Record<string, unknown>)
            : undefined;
        const source = nested ?? body;
        code =
          (source.code as string) ??
          (typeof body.error === 'string' ? body.error : undefined) ??
          this.defaultCodeFor(statusCode);
        message = this.normaliseMessage(source.message) ?? message;
        details = source.details;
      }
    } else if ((exception as { name?: string })?.name === 'MulterError') {
      // Multer upload errors (too many files, field mismatch, size limit) —
      // surface a clear 400 instead of a raw 500 "Unexpected field".
      const err = exception as { code?: string };
      // The route's multer config stashed its cap on the request (see
      // common/upload-limits.ts), so the copy can name the actual limit
      // instead of an unhelpful "one of the files is too large".
      const limit = uploadLimitOf(request);
      statusCode = HttpStatus.BAD_REQUEST;
      if (err.code === 'LIMIT_FILE_SIZE') {
        code = 'file_too_large';
        // multer aborts the stream at the cap, so the true size is unknown here —
        // name the limit rather than guess.
        message = limit
          ? `${limit.label} is over the ${formatBytes(limit.maxBytes)} limit. Please choose a smaller file.`
          : 'One of the files is too large.';
      } else if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        code = 'too_many_files';
        message = limit?.maxFiles
          ? `Too many files in one upload — please add at most ${limit.maxFiles} at a time.`
          : 'Too many files in one upload. Please add fewer at a time.';
      } else {
        code = 'upload_error';
        message = 'The upload could not be processed.';
      }
    } else if (this.pgCode(exception) === '22P02') {
      // OP264: "invalid text" for a column type. A malformed id in a link (not a uuid) is answered
      // like an id that does not exist; any other badly formed value is the caller's mistake (400).
      if (/type uuid/i.test(this.pgMessage(exception))) {
        statusCode = HttpStatus.NOT_FOUND;
        code = 'not_found';
        message = 'We could not find this item. The link may be wrong or out of date.';
      } else {
        statusCode = HttpStatus.BAD_REQUEST;
        code = 'invalid_value';
        message = 'One of the values is not in the right format.';
      }
    } else if (this.pgCode(exception) && /^\d{5}$/.test(this.pgCode(exception)!)) {
      // Postgres constraint violations (TypeORM QueryFailedError). Map to clean,
      // user-safe messages instead of leaking raw SQL. Specific services may
      // still throw their own richer messages before reaching here.
      const pg = this.pgCode(exception)!;
      const map: Record<string, { status: number; code: string; message: string }> = {
        '23503': { status: HttpStatus.CONFLICT, code: 'reference_conflict', message: "This item can't be changed or removed because other records still depend on it." },
        '23505': { status: HttpStatus.CONFLICT, code: 'duplicate_conflict', message: 'A record with these details already exists.' },
        '23502': { status: HttpStatus.BAD_REQUEST, code: 'missing_required_field', message: 'A required field is missing.' },
        '23514': { status: HttpStatus.BAD_REQUEST, code: 'invalid_value', message: 'One of the values is not allowed.' },
      };
      const hit = map[pg];
      if (hit) { statusCode = hit.status; code = hit.code; message = hit.message; }
      else message = 'A database constraint prevented this operation.';
    }
    // SEC59: anything else (a plain Error, an unmapped database error) keeps the general message;
    // its own text can name tables or internals, so it goes only to the server log below.
    const logged = !(exception instanceof HttpException) && exception instanceof Error ? exception.message : message;

    if (statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `[${requestId ?? '-'}] ${request.method} ${request.url} → ${statusCode}: ${logged}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.status(statusCode).json({
      statusCode,
      code,
      message: brandText(message), // SW60
      ...(details !== undefined ? { details } : {}),
      requestId,
    });
  }

  /**
   * Extract the Postgres SQLSTATE from a TypeORM QueryFailedError (or raw pg error). SQLSTATEs are
   * five digits or capital letters (e.g. 22P02, 40P01); only the all-digit ones are mapped as
   * constraint errors above, so other lettered codes keep the general 500.
   */
  private pgCode(exception: unknown): string | undefined {
    const e = exception as { code?: unknown; driverError?: { code?: unknown } };
    const raw = e?.driverError?.code ?? e?.code;
    return typeof raw === 'string' && /^[0-9A-Z]{5}$/.test(raw) ? raw : undefined;
  }

  /** The database's own error text, read only to tell error kinds apart; never sent to the browser. */
  private pgMessage(exception: unknown): string {
    const e = exception as { message?: unknown; driverError?: { message?: unknown } };
    const raw = e?.driverError?.message ?? e?.message;
    return typeof raw === 'string' ? raw : '';
  }

  private normaliseMessage(message: unknown): string | undefined {
    if (Array.isArray(message)) return message.join('; ');
    if (typeof message === 'string') return message;
    return undefined;
  }

  private defaultCodeFor(statusCode: number): string {
    return HttpStatus[statusCode] ?? 'ERROR';
  }
}
