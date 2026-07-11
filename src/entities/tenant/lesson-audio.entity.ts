// src/entities/tenant/lesson-audio.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * tenant.lesson_audio — 1:1 with an audio lesson (scope §12.3).
 * waveform_peaks (M3 delta) is intentionally unmapped: it is only needed by the
 * deferred media GET endpoint, and leaving it off keeps queries tolerant of
 * tenants where the delta column has not been applied yet.
 */
@Entity({ name: 'lesson_audio' })
export class LessonAudio {
  @PrimaryColumn({ name: 'lesson_id', type: 'uuid' })
  lessonId: string;

  @Column({ name: 'storage_key', type: 'varchar', length: 500 })
  storageKey: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255 })
  fileName: string;

  @Column({ name: 'file_size_bytes', type: 'bigint' })
  fileSizeBytes: string;

  @Column({ name: 'file_format', type: 'varchar', length: 10 })
  fileFormat: string;

  @Column({ name: 'duration_seconds', type: 'int', nullable: true })
  durationSeconds: number | null;

  @Column({ name: 'min_listen_percent', type: 'int', default: 90 })
  minListenPercent: number;

  /** Optional cover/thumbnail image for the audio track (added after upload). */
  @Column({ name: 'thumbnail_url', type: 'text', nullable: true })
  thumbnailUrl: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
