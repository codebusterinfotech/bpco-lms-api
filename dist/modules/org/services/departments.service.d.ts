import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { AuditService } from '../../../common/services/audit.service';
import { CreateDepartmentDto, UpdateDepartmentDto } from '../dto/departments.dto';
export interface DepartmentDto {
    id: string;
    name: string;
    shortCode: string | null;
    description: string | null;
    departmentHead: {
        id: string;
        name: string;
    } | null;
    userCount: number;
    createdAt: string;
    updatedAt: string;
}
export declare class DepartmentsService {
    private readonly tenantDb;
    private readonly audit;
    constructor(tenantDb: TenantDataSourceService, audit: AuditService);
    list(q?: string, sort?: string): Promise<{
        items: DepartmentDto[];
    }>;
    get(id: string): Promise<DepartmentDto>;
    create(dto: CreateDepartmentDto): Promise<DepartmentDto>;
    update(id: string, dto: UpdateDepartmentDto): Promise<DepartmentDto>;
    remove(id: string, moveTo: string | undefined): Promise<void>;
    private assertHeadValid;
    private headNameMap;
    private toDto;
    private parseSort;
    private notFound;
    private nameTaken;
}
