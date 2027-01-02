import { MigrationInterface, QueryRunner } from 'typeorm';
export declare class ReserveExtraNames1860000000000 implements MigrationInterface {
    name: string;
    up(queryRunner: QueryRunner): Promise<void>;
    down(queryRunner: QueryRunner): Promise<void>;
}
