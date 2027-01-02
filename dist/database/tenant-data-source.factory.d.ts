import { DataSource, EntityManager, EntityTarget, Repository } from 'typeorm';
export declare class TenantDataSourceService {
    private readonly dataSource;
    constructor(dataSource: DataSource);
    runInTenant<T>(callback: (manager: EntityManager) => Promise<T>): Promise<T>;
    runInSchema<T>(schema: string, callback: (manager: EntityManager) => Promise<T>): Promise<T>;
    withRepo<Entity extends object, T>(entity: EntityTarget<Entity>, callback: (repo: Repository<Entity>) => Promise<T>): Promise<T>;
}
