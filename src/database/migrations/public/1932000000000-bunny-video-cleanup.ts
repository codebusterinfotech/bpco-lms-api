// src/database/migrations/public/1932000000000-bunny-video-cleanup.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LF73 (user chose b, 2026-11-11): one queue for every Bunny Stream video that has to be
 * deleted, whatever the reason. BunnyCleanupService works through it: retried with growing
 * gaps, at most 10 attempts, then `failed` plus one team alert (LF77). `kept` = the safety
 * check found the video is a lesson's current video, so it was not deleted.
 * In public, not per workspace: a purged workspace's schema is dropped while its videos
 * may still be waiting here.
 */
export class BunnyVideoCleanup1932000000000 implements MigrationInterface {
  name = 'BunnyVideoCleanup1932000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.bunny_video_cleanup (
        bunny_video_id VARCHAR(100) PRIMARY KEY,
        schema_name    VARCHAR(100),
        lesson_id      UUID,
        reason         VARCHAR(20)  NOT NULL CHECK (reason IN ('replaced', 'abandoned', 'lesson_deleted', 'workspace_deleted')),
        state          VARCHAR(10)  NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'done', 'failed', 'kept')),
        attempts       INT          NOT NULL DEFAULT 0,
        last_error     TEXT,
        not_before     TIMESTAMPTZ  NOT NULL DEFAULT now(),
        created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
        done_at        TIMESTAMPTZ
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_bunny_video_cleanup_due ON public.bunny_video_cleanup (not_before) WHERE state = 'waiting'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS public.bunny_video_cleanup`);
  }
}
