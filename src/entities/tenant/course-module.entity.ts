// src/entities/tenant/course-module.entity.ts
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * tenant.modules — course modules (scope §4). Named CourseModule to avoid
 * colliding with NestJS's `Module` decorator at call sites.
 */
@Entity({ name: 'modules' })
export class CourseModule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'course_id', type: 'uuid' })
  courseId: string;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @Column({ name: 'unlock_offset_days', type: 'int', nullable: true })
  unlockOffsetDays: number | null;

  /** OP174: a fixed unlock day ('YYYY-MM-DD'); it opens at 12:00 AM in the workspace time zone. */
  @Column({ name: 'unlock_date', type: 'date', nullable: true })
  unlockDate: string | null;

  @Column({ name: 'lesson_count', type: 'int', default: 0 })
  lessonCount: number;

  // bigint maps to string in the pg driver to avoid precision loss.
  @Column({ name: 'storage_bytes', type: 'bigint', default: 0 })
  storageBytes: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  /**
   * Soft delete, for the same reason as Lesson: deleting a module used to
   * cascade in the database and physically remove its lessons, destroying the
   * Bunny video reference before the retention window could apply.
   */
  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
