// src/entities/tenant/lesson.entity.ts
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type LessonContentType =
  | 'video'
  | 'pdf'
  | 'audio'
  | 'text'
  | 'quiz'
  | 'image_gallery'
  | 'youtube'
  | 'external_link';

/** tenant.lessons — common lesson fields; per-type content lives in sub-tables. */
@Entity({ name: 'lessons' })
export class Lesson {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'module_id', type: 'uuid' })
  moduleId: string;

  @Column({ name: 'course_id', type: 'uuid' })
  courseId: string;

  @Column({ name: 'content_type', type: 'varchar', length: 20 })
  contentType: LessonContentType;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @Column({ name: 'estimated_duration_minutes', type: 'int', nullable: true })
  estimatedDurationMinutes: number | null;

  @Column({ name: 'is_required', type: 'boolean', default: true })
  isRequired: boolean;

  /** OP164: the Completion switch Off. The lesson is completed when the learner opens it (no rule). */
  @Column({ name: 'complete_on_open', type: 'boolean', default: false })
  completeOnOpen: boolean;

  @Column({ name: 'unlock_offset_days', type: 'int', nullable: true })
  unlockOffsetDays: number | null;

  /** OP174: a fixed unlock day ('YYYY-MM-DD'); it opens at 12:00 AM in the workspace time zone. */
  @Column({ name: 'unlock_date', type: 'date', nullable: true })
  unlockDate: string | null;

  @Column({ name: 'storage_bytes', type: 'bigint', default: 0 })
  storageBytes: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  /**
   * Soft delete. Declared as @DeleteDateColumn so every repository query
   * excludes deleted lessons automatically — there are ~34 call sites, and
   * relying on each to remember an `IsNull()` filter would eventually leak a
   * deleted lesson to a learner. Use `withDeleted: true` to see them.
   *
   * The row is kept so the lesson can be restored, and so its Bunny video
   * reference survives long enough for the retention window to run.
   */
  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  /** OP79: when a deleted lesson's files went to the clean-up queue; it cannot be restored after that. */
  @Column({ name: 'files_queued_at', type: 'timestamptz', nullable: true })
  filesQueuedAt: Date | null;
}
