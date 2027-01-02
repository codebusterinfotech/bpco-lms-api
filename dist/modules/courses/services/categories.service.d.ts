import { AuditService } from '../../../common/services/audit.service';
import { CreateCategoryDto, UpdateCategoryDto } from '../dto/category.dto';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
export interface CategoryDto {
    id: string;
    name: string;
    description: string | null;
    color: string | null;
    course_count: number;
    created_at: string;
}
export declare class CategoriesService {
    private readonly tenantDb;
    private readonly audit;
    constructor(tenantDb: TenantDataSourceService, audit: AuditService);
    list(): Promise<{
        items: CategoryDto[];
    }>;
    create(dto: CreateCategoryDto): Promise<CategoryDto>;
    update(id: string, dto: UpdateCategoryDto): Promise<CategoryDto>;
    remove(id: string): Promise<void>;
    private courseCountsByCategory;
    private assertNameAvailable;
    private getRow;
}
