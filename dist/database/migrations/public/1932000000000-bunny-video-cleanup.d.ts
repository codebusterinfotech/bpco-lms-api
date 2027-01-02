import { MigrationInterface, QueryRunner } from 'typeorm';
export declare class BunnyVideoCleanup1932000000000 implements MigrationInterface {
    name: string;
    up(queryRunner: QueryRunner): Promise<void>;
    down(queryRunner: QueryRunner): Promise<void>;
}
