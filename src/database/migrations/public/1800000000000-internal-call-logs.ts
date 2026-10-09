// src/database/migrations/public/1800000000000-internal-call-logs.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/** BP-2.1 / DEC-15: every internal call (accepted or refused) is logged; kept 90 days. */
export class InternalCallLogs1800000000000 implements MigrationInterface {
  name = 'InternalCallLogs1800000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.internal_call_logs (
        id           BIGSERIAL PRIMARY KEY,
        direction    VARCHAR(20) NOT NULL CHECK (direction IN ('from_marketing','to_marketing')),
        key_id       VARCHAR(100),
        method       VARCHAR(10) NOT NULL,
        path         VARCHAR(500) NOT NULL,
        request_id   VARCHAR(100),
        ip           VARCHAR(64) NOT NULL,
        result       VARCHAR(30) NOT NULL,
        status       INT NOT NULL,
        duration_ms  INT NOT NULL DEFAULT 0,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_internal_call_logs_created ON public.internal_call_logs (created_at)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS public.internal_call_logs`);
  }
}
