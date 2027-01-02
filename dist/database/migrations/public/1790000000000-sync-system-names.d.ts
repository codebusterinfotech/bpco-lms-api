import { MigrationInterface, QueryRunner } from 'typeorm';
export declare class SyncSystemNames1790000000000 implements MigrationInterface {
    name: string;
    up(queryRunner: QueryRunner): Promise<void>;
    down(): Promise<void>;
}
