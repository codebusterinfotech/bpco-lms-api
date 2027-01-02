import { Request, Response } from 'express';
import { SettableStatus } from '../workspace/workspace-control.service';
import { InternalWorkspacesService } from './internal-workspaces.service';
import { AuditLogsQueryDto, SignInEventsQueryDto } from '../audit/audit-logs.dto';
import { AuditLogsService } from '../audit/audit-logs.service';
declare class AdminDto {
    email: string;
    name: string;
    passwordHash?: string;
}
declare class LimitsDto {
    maxUsers: number | null;
    storageGb: number | null;
    features: Record<string, boolean>;
}
declare class CreateWorkspaceDto {
    orderId: string;
    name: string;
    displayName: string;
    kind: 'trial' | 'paid';
    admin: AdminDto;
    limits: LimitsDto;
    trialEndsAt?: string;
}
declare class SetStatusDto {
    status: SettableStatus;
    reason?: string;
    endsAt?: string;
}
declare class SetLimitsDto {
    maxUsers?: number | null;
    storageGb?: number | null;
    features?: Record<string, boolean>;
}
declare class LoginTokenDto {
    email?: string;
}
type InternalReq = Request & {
    internalAuth?: {
        keyId: string;
    };
};
export declare class InternalWorkspacesController {
    private readonly svc;
    private readonly auditLogs;
    constructor(svc: InternalWorkspacesService, auditLogs: AuditLogsService);
    nameCheck(name: string): Promise<import("../../common/workspace-names").NameCheck>;
    create(dto: CreateWorkspaceDto, req: InternalReq, res: Response): Promise<{
        workspaceId: string;
        subdomain: string;
        status: string;
        adminUrl: string;
        ownerIdentityId: string | null;
    }>;
    setStatus(id: string, dto: SetStatusDto, req: InternalReq): Promise<{
        id: string;
        status: string;
    }>;
    setLimits(id: string, dto: SetLimitsDto, req: InternalReq): Promise<{
        id: string;
    } & import("../workspace/workspace-control.service").WorkspaceLimits>;
    remove(id: string, req: InternalReq): Promise<{
        id: string;
        status: "deleted";
        purgeAfter: Date;
    }>;
    usage(id: string): Promise<{
        workspaceId: string;
        status: string;
        users: {
            used: number;
            max: number | null;
        };
        storage: {
            usedBytes: number;
            maxBytes: number | null;
        };
        features: Record<string, boolean>;
    }>;
    platformSignIns(query: SignInEventsQueryDto): Promise<{
        data: {
            device: string | null;
        }[];
        pagination: {
            page: number;
            page_size: number;
            total: any;
            total_pages: number;
        };
    }>;
    auditChanges(id: string, query: AuditLogsQueryDto): Promise<{
        data: {
            ip_address?: unknown;
            actor_email: string | null;
            before_value: unknown;
            after_value: unknown;
            details: unknown;
            device: string | null;
        }[];
        pagination: {
            page: number;
            page_size: number;
            total: any;
            total_pages: number;
        };
        scope_empty: boolean;
    }>;
    auditSignIns(id: string, query: SignInEventsQueryDto): Promise<{
        data: {
            ip_address?: unknown;
            details: unknown;
            device: string | null;
        }[];
        pagination: {
            page: number;
            page_size: number;
            total: any;
            total_pages: number;
        };
        scope_empty: boolean;
    }>;
    loginToken(id: string, dto: LoginTokenDto): Promise<{
        url: string;
        expiresInSec: number;
    }>;
}
export {};
