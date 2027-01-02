import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { AuditService } from '../../../common/services/audit.service';
import { AddCohortMembersDto, CreateCohortDto, UpdateCohortDto } from '../dto/cohorts.dto';
export interface CohortDto {
    id: string;
    name: string;
    description: string | null;
    status: 'active' | 'archived';
    memberCount: number;
    createdBy: {
        id: string;
        name: string;
    };
    archivedBy: {
        id: string;
        name: string;
    } | null;
    archivedAt: string | null;
    createdAt: string;
    updatedAt: string;
}
export interface CohortMemberDto {
    id: string;
    name: string;
    email: string;
    status: string;
    department: {
        id: string;
        name: string;
    } | null;
    roles: string[];
    addedAt: string;
    addedBy: {
        id: string;
        name: string;
    } | null;
}
export declare class CohortsService {
    private readonly tenantDb;
    private readonly audit;
    constructor(tenantDb: TenantDataSourceService, audit: AuditService);
    list(query: {
        page?: number;
        pageSize?: number;
        sort?: string;
        q?: string;
        status?: string;
    }): Promise<{
        items: CohortDto[];
        page: number;
        pageSize: number;
        totalItems: number;
        totalPages: number;
    }>;
    get(id: string): Promise<CohortDto>;
    listMembers(id: string): Promise<{
        items: CohortMemberDto[];
    }>;
    create(dto: CreateCohortDto): Promise<CohortDto>;
    update(id: string, dto: UpdateCohortDto): Promise<CohortDto>;
    archive(id: string): Promise<CohortDto>;
    addMembers(id: string, dto: AddCohortMembersDto): Promise<{
        cohort: CohortDto;
        added: number;
        alreadyMembers: number;
        skippedDeactivated: number;
    }>;
    removeMember(id: string, userId: string): Promise<void>;
    private recomputeMemberCount;
    private userNameMap;
    private assertNameFree;
    private toDto;
    private parseSort;
    private notFound;
    private archived;
}
