// src/database/migrations/public/1933000000000-storage-file-cleanup.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * OP79 (DEC-182): one queue for every Bunny Storage file (PDF, audio, gallery and text
 * pictures) that has to be removed: replaced or removed content after 7 days, files of
 * lessons deleted longer than the workspace's retention days. StorageFileCleanupService
 * works through it, same rules as the video queue (LF73, LF77): retried with growing gaps,
 * at most 10 attempts, then `failed` plus one team alert; `kept` = still used by a live
 * lesson or course, so not removed. In public, like bunny_video_cleanup, so one loop
 * covers every workspace.
 */
export class StorageFileCleanup1933000000000 implements MigrationInterface {
  name = 'StorageFileCleanup1933000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.storage_file_cleanup (
        storage_key  VARCHAR(1000) PRIMARY KEY,
        schema_name  VARCHAR(100),
        lesson_id    UUID,
        reason       VARCHAR(20)  NOT NULL CHECK (reason IN ('replaced', 'removed', 'unused_picture', 'lesson_deleted')),
        state        VARCHAR(10)  NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'done', 'failed', 'kept')),
        attempts     INT          NOT NULL DEFAULT 0,
        last_error   TEXT,
        not_before   TIMESTAMPTZ  NOT NULL DEFAULT now(),
        created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
        done_at      TIMESTAMPTZ
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_storage_file_cleanup_due ON public.storage_file_cleanup (not_before) WHERE state = 'waiting'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS public.storage_file_cleanup`);
  }
}
