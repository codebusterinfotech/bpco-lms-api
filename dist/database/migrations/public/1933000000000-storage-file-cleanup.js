"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.StorageFileCleanup1933000000000 = void 0;
class StorageFileCleanup1933000000000 {
    name = 'StorageFileCleanup1933000000000';
    async up(queryRunner) {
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
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_storage_file_cleanup_due ON public.storage_file_cleanup (not_before) WHERE state = 'waiting'`);
    }
    async down(queryRunner) {
        await queryRunner.query(`DROP TABLE IF EXISTS public.storage_file_cleanup`);
    }
}
exports.StorageFileCleanup1933000000000 = StorageFileCleanup1933000000000;
//# sourceMappingURL=1933000000000-storage-file-cleanup.js.map