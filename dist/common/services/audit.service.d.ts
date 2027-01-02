import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
export type AuditCategory = 'user' | 'department' | 'cohort' | 'course' | 'module' | 'lesson' | 'quiz' | 'certificate' | 'enrolment' | 'tenant_config' | 'branding' | 'export' | 'org';
declare const ROLE_ORDER: readonly ["tenant_admin", "instructor", "manager", "learner"];
export type AuditActorRole = (typeof ROLE_ORDER)[number] | 'system' | 'elevityhub';
export declare function mainRole(roles: string[] | undefined, userId: string | undefined): AuditActorRole | null;
export interface AuditEntry {
    action: string;
    category: AuditCategory;
    entityType?: string;
    entityId?: string | null;
    entityLabel?: string | null;
    before?: unknown;
    after?: unknown;
    details?: Record<string, unknown>;
    actorLabel?: string | null;
    actorRole?: AuditActorRole;
    courseId?: string | null;
}
export declare class AuditService {
    private readonly tenantDb;
    private readonly logger;
    constructor(tenantDb: TenantDataSourceService);
    log(entry: AuditEntry): Promise<void>;
    logInSchema(schema: string, entry: AuditEntry): Promise<void>;
    logWith(manager: EntityManager, entry: AuditEntry): Promise<void>;
    private insert;
    private itemOf;
}
export {};
