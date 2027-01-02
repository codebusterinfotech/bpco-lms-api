import { MigrationInterface, QueryRunner } from 'typeorm';
export declare class DirectoryIdentityRequired1780000000000 implements MigrationInterface {
    name: string;
    up(queryRunner: QueryRunner): Promise<void>;
    down(queryRunner: QueryRunner): Promise<void>;
}
