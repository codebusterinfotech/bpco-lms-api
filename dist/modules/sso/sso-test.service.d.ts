import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
export interface SsoTestPerson {
    name: string;
    number: string;
    designation: string | null;
}
export interface SsoTestPeople {
    items: SsoTestPerson[];
    total: number;
    page: number;
    limit: number;
}
export declare class SsoTestService {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    people(q?: string, page?: number): Promise<SsoTestPeople>;
    token(personNumber: string): Promise<{
        url: string;
    }>;
    private learners;
}
