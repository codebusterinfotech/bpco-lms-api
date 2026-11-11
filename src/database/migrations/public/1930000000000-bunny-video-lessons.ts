// src/database/migrations/public/1930000000000-bunny-video-lessons.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LF71: one Bunny Stream library holds every workspace's videos, and each workspace has its
 * own schema, so the Bunny webhook needs to find a video's workspace and lesson from its ID.
 * Filled when an upload ticket is made; existing tickets are copied in by the tenant
 * migration `lesson_video_real_status` (it runs for every workspace).
 */
export class BunnyVideoLessons1930000000000 implements MigrationInterface {
  name = 'BunnyVideoLessons1930000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.bunny_video_lessons (
        bunny_video_id VARCHAR(100) PRIMARY KEY,
        schema_name    VARCHAR(100) NOT NULL,
        lesson_id      UUID         NOT NULL,
        created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
      )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS public.bunny_video_lessons`);
  }
}
