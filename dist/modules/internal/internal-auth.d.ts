import { CallHandler, CanActivate, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { DataSource } from 'typeorm';
import { RedisService } from '../../common/services/redis.service';
export declare class InternalAuditService {
    private readonly ds;
    private readonly logger;
    constructor(ds: DataSource);
    log(entry: {
        keyId: string | null;
        method: string;
        path: string;
        requestId: string | null;
        ip: string;
        result: string;
        status: number;
        durationMs: number;
    }): Promise<void>;
    cleanup(): Promise<number>;
}
export declare class InternalAuthGuard implements CanActivate {
    private readonly redis;
    private readonly audit;
    constructor(redis: RedisService, audit: InternalAuditService);
    canActivate(context: ExecutionContext): Promise<boolean>;
}
export declare class InternalAuditInterceptor implements NestInterceptor {
    private readonly audit;
    constructor(audit: InternalAuditService);
    intercept(context: ExecutionContext, next: CallHandler): Observable<unknown>;
}
