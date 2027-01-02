import { DataSource } from 'typeorm';
export declare function upsertSeedIdentity(ds: DataSource, email: string, passwordHash: string): Promise<string>;
