export interface SqlRunner {
    query(sql: string, params?: unknown[]): Promise<unknown>;
}
export declare const SESSION_REVOKED_REASONS: string;
export declare const TENANT_MIGRATIONS: Array<{
    name: string;
    ddl: (schema: string) => string;
}>;
export declare const PUBLIC_MIGRATIONS: Array<{
    name: string;
    ddl: string;
}>;
export declare function applyTenantMigrations(runner: SqlRunner, schema: string): Promise<void>;
export declare const CERTIFICATE_PREFIX_SQL = "UPPER(REGEXP_REPLACE(SUBSTRING(subdomain FROM 1 FOR 6), '[^A-Za-z0-9]', '', 'g'))";
