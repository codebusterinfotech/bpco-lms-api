// src/entities/tenant/lesson-video.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/** tenant.lesson_video — 1:1 with a video lesson (scope §12.1). */
@Entity({ name: 'lesson_video' })
export class LessonVideo {
  @PrimaryColumn({ name: 'lesson_id', type: 'uuid' })
  lessonId: string;

  @Column({ name: 'video_provider', type: 'varchar', length: 20 })
  videoProvider: string;

  @Column({ name: 'video_provider_ref', type: 'varchar', length: 500 })
  videoProviderRef: string;

  @Column({ name: 'file_size_bytes', type: 'bigint' })
  fileSizeBytes: string;

  @Column({ name: 'duration_seconds', type: 'int', nullable: true })
  durationSeconds: number | null;

  @Column({ name: 'processing_status', type: 'varchar', length: 20, default: 'queued' })
  processingStatus: string;

  @Column({ name: 'processing_progress_pct', type: 'int', default: 0 })
  processingProgressPct: number;

  @Column({ name: 'processing_error', type: 'text', nullable: true })
  processingError: string | null;

  @Column({ name: 'qualities_available', type: 'jsonb', nullable: true })
  qualitiesAvailable: string[] | null;

  @Column({ name: 'thumbnail_url', type: 'text', nullable: true })
  thumbnailUrl: string | null;

  @Column({ name: 'min_watch_percent', type: 'int', default: 90 })
  minWatchPercent: number;

  /**
   * Set once the remote Bunny asset has been deleted by the retention job.
   * Makes the purge idempotent, and lets a restored lesson tell the admin its
   * video is gone rather than showing a dead player.
   */
  @Column({ name: 'bunny_purged_at', type: 'timestamptz', nullable: true })
  bunnyPurgedAt: Date | null;

  /** When the size was taken from Bunny instead of the browser (SEC62, DEC-79). */
  @Column({ name: 'size_confirmed_at', type: 'timestamptz', nullable: true })
  sizeConfirmedAt: Date | null;

  /**
   * OP72: everything Bunny stores for this video (original + encoded copies), saved once
   * encoding has finished; for our own cost checks, never shown to customers (DEC-79).
   */
  @Column({ name: 'bunny_total_bytes', type: 'bigint', nullable: true })
  bunnyTotalBytes: string | null;

  /** LF71: when the current video started processing; the safety job alerts after 2 hours. */
  @Column({ name: 'processing_since', type: 'timestamptz', nullable: true })
  processingSince: Date | null;

  /** LF71: time of the newest Bunny event applied; an older event never overwrites it. */
  @Column({ name: 'status_event_at', type: 'timestamptz', nullable: true })
  statusEventAt: Date | null;

  /** LF71: set when the team was alerted about this video being stuck (one alert per video). */
  @Column({ name: 'stuck_alert_sent_at', type: 'timestamptz', nullable: true })
  stuckAlertSentAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
