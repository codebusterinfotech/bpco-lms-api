import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
export interface DesignationDto {
    id: number;
    name: string;
    g_shortcode: string | null;
    dg_name: string;
    hierarchy: number;
}
export declare class DesignationsService {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    list(): Promise<{
        items: DesignationDto[];
    }>;
}
