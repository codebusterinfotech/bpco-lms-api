// src/database/tenant-data-source.factory.ts
import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, EntityTarget, Repository } from 'typeorm';
import { InjectDataSource } from '@nestjs/typeorm';
import { getTenantSchemaOrThrow } from '../common/context/async-context';

@Injectable()
export class TenantDataSourceService {
  constructor(
    @InjectDataSource('default')
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Run a callback within a transaction whose search_path is set to the
   * current request's tenant schema. All TypeORM operations inside the
   * callback see that schema as their default for non-qualified table refs.
   */
  async runInTenant<T>(
    callback: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.runInSchema(getTenantSchemaOrThrow(), callback);
  }

  /**
   * Run a callback against an explicitly named tenant schema, independent of
   * the request context. Used by central login, which has no resolved tenant
   * and must probe candidate tenants' schemas one at a time.
   */
  async runInSchema<T>(
    schema: string,
    callback: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      // SET LOCAL is transaction-scoped; auto-resets when tx ends
      await manager.query(`SET LOCAL search_path TO "${schema}", public`);
      return callback(manager);
    });
  }

  /**
   * Convenience: get a repository inside a tenant transaction.
   * Useful for service methods that do a single query.
   */
  async withRepo<Entity extends object, T>(
    entity: EntityTarget<Entity>,
    callback: (repo: Repository<Entity>) => Promise<T>,
  ): Promise<T> {
    return this.runInTenant(async (manager) => {
      const repo = manager.getRepository(entity);
      return callback(repo);
    });
  }
}
