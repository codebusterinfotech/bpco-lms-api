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
      statusCode = HttpStatus.BAD_REQUEST;
      code = 'upload_error';
      message =
        err.code === 'LIMIT_UNEXPECTED_FILE'
          ? 'Too many files in one upload. Please add fewer at a time.'
          : err.code === 'LIMIT_FILE_SIZE'
            ? 'One of the files is too large.'
            : 'The upload could not be processed.';
    } else if (this.pgCode(exception)) {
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
    } else if (exception instanceof Error) {
      message = exception.message;
    }

    if (statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `[${requestId ?? '-'}] ${request.method} ${request.url} → ${statusCode}: ${message}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.status(statusCode).json({
      statusCode,
      code,
      message,
      ...(details !== undefined ? { details } : {}),
      requestId,
    });
  }

  /** Extract the Postgres SQLSTATE from a TypeORM QueryFailedError (or raw pg error). */
  private pgCode(exception: unknown): string | undefined {
    const e = exception as { code?: unknown; driverError?: { code?: unknown } };
    const raw = e?.driverError?.code ?? e?.code;
    return typeof raw === 'string' && /^\d{5}$/.test(raw) ? raw : undefined;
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
