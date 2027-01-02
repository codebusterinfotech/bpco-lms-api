import { AuditService } from '../../../common/services/audit.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { CreateModuleDto, ReorderModulesDto, UpdateModuleDto } from '../dto/module.dto';
import { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';
import { EnrolmentRollupService } from '../../enrolments/enrolment-rollup.service';
export declare class ModulesService {
    private readonly tenantDb;
    private readonly audit;
    private readonly rollup;
    private readonly limits;
    constructor(tenantDb: TenantDataSourceService, audit: AuditService, rollup: EnrolmentRollupService, limits: WorkspaceLimitsService);
    create(courseId: string, dto: CreateModuleDto): Promise<{
        id: string;
        course_id: string;
        title: string;
        description: string | null;
        sort_order: number;
        lesson_count: number;
        storage_bytes: number;
        unlock_offset_days: number | null;
        unlock_date: string | null;
        is_required: boolean;
        completion_rule_override: null;
        created_at: string;
        updated_at: string;
    }>;
    update(moduleId: string, dto: UpdateModuleDto): Promise<{
        id: string;
        course_id: string;
        title: string;
        description: string | null;
        sort_order: number;
        lesson_count: number;
        storage_bytes: number;
        unlock_offset_days: number | null;
        unlock_date: string | null;
        is_required: boolean;
        completion_rule_override: null;
        created_at: string;
        updated_at: string;
    }>;
    remove(moduleId: string): Promise<void>;
    reorder(courseId: string, dto: ReorderModulesDto): Promise<{
        id: string;
        course_id: string;
        title: string;
        description: string | null;
        sort_order: number;
        lesson_count: number;
        storage_bytes: number;
        unlock_offset_days: number | null;
        unlock_date: string | null;
        is_required: boolean;
        completion_rule_override: null;
        created_at: string;
        updated_at: string;
    }[]>;
    private nextSortOrder;
    private getRow;
    private assertCourseMutable;
    listDeleted(courseId: string): Promise<Array<{
        id: string;
        title: string;
        deleted_at: string;
        lesson_count: number;
    }>>;
    restore(moduleId: string): Promise<void>;
    private recomputeCourseCounts;
}
