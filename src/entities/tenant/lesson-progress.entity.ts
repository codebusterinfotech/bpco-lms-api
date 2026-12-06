// src/entities/tenant/lesson-progress.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** tenant.lesson_progress — per-lesson learner progress (scope §16). */
@Entity({ name: 'lesson_progress' })
export class LessonProgress {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'enrolment_id', type: 'uuid' })
  enrolmentId: string;

  @Column({ name: 'lesson_id', type: 'uuid' })
  lessonId: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'course_id', type: 'uuid' })
  courseId: string;

  @Column({ type: 'varchar', length: 20, default: 'not_started' })
  status: string;

  @Column({ name: 'video_position_seconds', type: 'int', nullable: true })
  videoPositionSeconds: number | null;

  @Column({ name: 'video_max_seen_seconds', type: 'int', nullable: true })
  videoMaxSeenSeconds: number | null;

  @Column({ name: 'audio_position_seconds', type: 'int', nullable: true })
  audioPositionSeconds: number | null;

  @Column({ name: 'audio_max_seen_seconds', type: 'int', nullable: true })
  audioMaxSeenSeconds: number | null;

  @Column({ name: 'pdf_last_page', type: 'int', nullable: true })
  pdfLastPage: number | null;

  @Column({ name: 'pdf_max_page_reached', type: 'int', nullable: true })
  pdfMaxPageReached: number | null;

  @Column({ name: 'gallery_position', type: 'int', nullable: true })
  galleryPosition: number | null;

  @Column({ name: 'gallery_max_seen', type: 'int', nullable: true })
  galleryMaxSeen: number | null;

  /** OP180: the gallery images the learner opened, by image id (the first image counts on opening). */
  @Column({ name: 'gallery_seen_image_ids', type: 'uuid', array: true, default: () => "'{}'" })
  gallerySeenImageIds: string[];

  @Column({ name: 'text_scrolled_to_bottom', type: 'boolean', default: false })
  textScrolledToBottom: boolean;

  @Column({ name: 'youtube_max_percent', type: 'int', nullable: true })
  youtubeMaxPercent: number | null;

  /** OP182: YouTube seconds counted by the server, as for video (videoMaxSeenSeconds). */
  @Column({ name: 'youtube_max_seen_seconds', type: 'int', nullable: true })
  youtubeMaxSeenSeconds: number | null;

  @Column({ name: 'external_link_visited', type: 'boolean', default: false })
  externalLinkVisited: boolean;

  @Column({ name: 'external_link_opened_at', type: 'timestamptz', nullable: true })
  externalLinkOpenedAt: Date | null;

  @Column({ name: 'completion_method', type: 'varchar', length: 20, nullable: true })
  completionMethod: string | null;

  @Column({ name: 'latest_attempt_id', type: 'uuid', nullable: true })
  latestAttemptId: string | null;

  @Column({ name: 'best_score_percent', type: 'decimal', precision: 5, scale: 2, nullable: true })
  bestScorePercent: string | null;

  @Column({ name: 'time_spent_seconds', type: 'int', default: 0 })
  timeSpentSeconds: number;

  @Column({ name: 'first_accessed_at', type: 'timestamptz', nullable: true })
  firstAccessedAt: Date | null;

  @Column({ name: 'last_accessed_at', type: 'timestamptz', nullable: true })
  lastAccessedAt: Date | null;

  @Column({ name: 'progress_saved_at', type: 'timestamptz', nullable: true })
  progressSavedAt: Date | null;

  /** OP238: video, audio and YouTube seconds a save may count but did not use (at most 120). */
  @Column({ name: 'play_allowance_seconds', type: 'double precision', default: 0 })
  playAllowanceSeconds: number;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
