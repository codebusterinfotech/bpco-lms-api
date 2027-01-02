"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var GlobalExceptionFilter_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.GlobalExceptionFilter = void 0;
const common_1 = require("@nestjs/common");
const async_context_1 = require("../context/async-context");
const upload_limits_1 = require("../upload-limits");
const brand_1 = require("../brand");
let GlobalExceptionFilter = GlobalExceptionFilter_1 = class GlobalExceptionFilter {
    logger = new common_1.Logger(GlobalExceptionFilter_1.name);
    catch(exception, host) {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse();
        const request = ctx.getRequest();
        const requestId = async_context_1.requestContext.getStore()?.requestId ??
            request.headers['x-request-id'];
        let statusCode = common_1.HttpStatus.INTERNAL_SERVER_ERROR;
        let code = 'INTERNAL_ERROR';
        let message = 'An unexpected error occurred.';
        let details;
        if (exception instanceof common_1.HttpException) {
            statusCode = exception.getStatus();
            const res = exception.getResponse();
            if (typeof res === 'string') {
                message = res;
                code = this.defaultCodeFor(statusCode);
            }
            else if (typeof res === 'object' && res !== null) {
                const body = res;
                const nested = typeof body.error === 'object' && body.error !== null
                    ? body.error
                    : undefined;
                const source = nested ?? body;
                code =
                    source.code ??
                        (typeof body.error === 'string' ? body.error : undefined) ??
                        this.defaultCodeFor(statusCode);
                message = this.normaliseMessage(source.message) ?? message;
                details = source.details;
            }
        }
        else if (exception?.name === 'MulterError') {
            const err = exception;
            const limit = (0, upload_limits_1.uploadLimitOf)(request);
            statusCode = common_1.HttpStatus.BAD_REQUEST;
            if (err.code === 'LIMIT_FILE_SIZE') {
                code = 'file_too_large';
                message = limit
                    ? `${limit.label} is over the ${(0, upload_limits_1.formatBytes)(limit.maxBytes)} limit. Please choose a smaller file.`
                    : 'One of the files is too large.';
            }
            else if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
                code = 'too_many_files';
                message = limit?.maxFiles
                    ? `Too many files in one upload — please add at most ${limit.maxFiles} at a time.`
                    : 'Too many files in one upload. Please add fewer at a time.';
            }
            else {
                code = 'upload_error';
                message = 'The upload could not be processed.';
            }
        }
        else if (this.pgCode(exception) === '22P02') {
            if (/type uuid/i.test(this.pgMessage(exception))) {
                statusCode = common_1.HttpStatus.NOT_FOUND;
                code = 'not_found';
                message = 'We could not find this item. The link may be wrong or out of date.';
            }
            else {
                statusCode = common_1.HttpStatus.BAD_REQUEST;
                code = 'invalid_value';
                message = 'One of the values is not in the right format.';
            }
        }
        else if (this.pgCode(exception) && /^\d{5}$/.test(this.pgCode(exception))) {
            const pg = this.pgCode(exception);
            const map = {
                '23503': { status: common_1.HttpStatus.CONFLICT, code: 'reference_conflict', message: "This item can't be changed or removed because other records still depend on it." },
                '23505': { status: common_1.HttpStatus.CONFLICT, code: 'duplicate_conflict', message: 'A record with these details already exists.' },
                '23502': { status: common_1.HttpStatus.BAD_REQUEST, code: 'missing_required_field', message: 'A required field is missing.' },
                '23514': { status: common_1.HttpStatus.BAD_REQUEST, code: 'invalid_value', message: 'One of the values is not allowed.' },
            };
            const hit = map[pg];
            if (hit) {
                statusCode = hit.status;
                code = hit.code;
                message = hit.message;
            }
            else
                message = 'A database constraint prevented this operation.';
        }
        const logged = !(exception instanceof common_1.HttpException) && exception instanceof Error ? exception.message : message;
        if (statusCode >= common_1.HttpStatus.INTERNAL_SERVER_ERROR) {
            this.logger.error(`[${requestId ?? '-'}] ${request.method} ${request.url} → ${statusCode}: ${logged}`, exception instanceof Error ? exception.stack : undefined);
        }
        response.status(statusCode).json({
            statusCode,
            code,
            message: (0, brand_1.brandText)(message),
            ...(details !== undefined ? { details } : {}),
            requestId,
        });
    }
    pgCode(exception) {
        const e = exception;
        const raw = e?.driverError?.code ?? e?.code;
        return typeof raw === 'string' && /^[0-9A-Z]{5}$/.test(raw) ? raw : undefined;
    }
    pgMessage(exception) {
        const e = exception;
        const raw = e?.driverError?.message ?? e?.message;
        return typeof raw === 'string' ? raw : '';
    }
    normaliseMessage(message) {
        if (Array.isArray(message))
            return message.join('; ');
        if (typeof message === 'string')
            return message;
        return undefined;
    }
    defaultCodeFor(statusCode) {
        return common_1.HttpStatus[statusCode] ?? 'ERROR';
    }
};
exports.GlobalExceptionFilter = GlobalExceptionFilter;
exports.GlobalExceptionFilter = GlobalExceptionFilter = GlobalExceptionFilter_1 = __decorate([
    (0, common_1.Catch)()
], GlobalExceptionFilter);
//# sourceMappingURL=global-exception.filter.js.map