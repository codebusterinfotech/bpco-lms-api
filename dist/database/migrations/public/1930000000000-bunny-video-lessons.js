"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BunnyVideoLessons1930000000000 = void 0;
class BunnyVideoLessons1930000000000 {
    name = 'BunnyVideoLessons1930000000000';
    async up(queryRunner) {
        await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.bunny_video_lessons (
        bunny_video_id VARCHAR(100) PRIMARY KEY,
        schema_name    VARCHAR(100) NOT NULL,
        lesson_id      UUID         NOT NULL,
        created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
      )`);
    }
    async down(queryRunner) {
        await queryRunner.query(`DROP TABLE IF EXISTS public.bunny_video_lessons`);
    }
}
exports.BunnyVideoLessons1930000000000 = BunnyVideoLessons1930000000000;
//# sourceMappingURL=1930000000000-bunny-video-lessons.js.map