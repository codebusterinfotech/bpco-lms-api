import { AsyncLocalStorage } from 'async_hooks';
export interface RequestContext {
    tenantId?: string;
    tenantSchema?: string;
    subdomain?: string;
    tenantStatus?: string;
    tenantAuthMode?: string;
    userId?: string;
    roles?: string[];
    authMethod?: 'password' | 'google' | 'sso';
    ip?: string;
    userAgent?: string;
    requestId: string;
}
export declare const requestContext: AsyncLocalStorage<RequestContext>;
export declare function getContext(): RequestContext;
export declare function ctxTenantId(): string;
export declare function getTenantSchemaOrThrow(): string;
