"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BunnyVideoCleanup1932000000000 = void 0;
class BunnyVideoCleanup1932000000000 {
    name = 'BunnyVideoCleanup1932000000000';
    async up(queryRunner) {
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
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_bunny_video_cleanup_due ON public.bunny_video_cleanup (not_before) WHERE state = 'waiting'`);
    }
    async down(queryRunner) {
        await queryRunner.query(`DROP TABLE IF EXISTS public.bunny_video_cleanup`);
    }
}
exports.BunnyVideoCleanup1932000000000 = BunnyVideoCleanup1932000000000;
//# sourceMappingURL=1932000000000-bunny-video-cleanup.js.map