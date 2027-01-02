import { MigrationInterface, QueryRunner } from 'typeorm';
export declare class NotificationTypesRecipients1900000000000 implements MigrationInterface {
    name: string;
    up(queryRunner: QueryRunner): Promise<void>;
    down(queryRunner: QueryRunner): Promise<void>;
}
