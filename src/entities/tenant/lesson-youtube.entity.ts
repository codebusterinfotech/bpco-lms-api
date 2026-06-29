// src/entities/tenant/lesson-youtube.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/** tenant.lesson_youtube — 1:1 with a youtube lesson (scope §12.7). */
@Entity({ name: 'lesson_youtube' })
export class LessonYoutube {
  @PrimaryColumn({ name: 'lesson_id', type: 'uuid' })
  lessonId: string;

  @Column({ name: 'youtube_video_id', type: 'varchar', length: 20 })
  youtubeVideoId: string;

  @Column({ name: 'youtube_url', type: 'text' })
  youtubeUrl: string;

  @Column({ name: 'cached_title', type: 'varchar', length: 255, nullable: true })
  cachedTitle: string | null;

  @Column({ name: 'cached_thumbnail', type: 'text', nullable: true })
  cachedThumbnail: string | null;

  @Column({ name: 'cached_duration_sec', type: 'int', nullable: true })
  cachedDurationSec: number | null;

  @Column({ name: 'metadata_fetched_at', type: 'timestamptz', nullable: true })
  metadataFetchedAt: Date | null;

  @Column({ name: 'min_watch_percent', type: 'int', nullable: true })
  minWatchPercent: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
