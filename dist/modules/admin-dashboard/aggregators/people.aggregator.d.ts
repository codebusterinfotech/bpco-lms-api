import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { DepartmentProgress, DueWeek, NewJoinersPayload, OnTimeRate } from '../dashboard.types';
export declare const NEW_JOINER_DAYS = 30;
export declare const JUST_JOINED_DAYS = 7;
export declare class PeopleAggregator {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    onTimeRate(): Promise<OnTimeRate>;
    learningHoursTotal(): Promise<number>;
    departments(): Promise<DepartmentProgress[]>;
    newJoiners(): Promise<NewJoinersPayload>;
    dueAhead(): Promise<DueWeek[]>;
}
