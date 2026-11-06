// src/entities/tenant/enrolment.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** tenant.enrolments — a learner's enrolment in a course (scope §14). */
@Entity({ name: 'enrolments' })
export class Enrolment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'course_id', type: 'uuid' })
  courseId: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'source_type', type: 'varchar', length: 15 })
  sourceType: string;

  @Column({ name: 'source_department_id', type: 'uuid', nullable: true })
  sourceDepartmentId: string | null;

  @Column({ name: 'source_cohort_id', type: 'uuid', nullable: true })
  sourceCohortId: string | null;

  @Column({ name: 'enrolled_by', type: 'uuid', nullable: true })
  enrolledBy: string | null;

  @Column({ type: 'varchar', length: 15, default: 'active' })
  status: string;

  @CreateDateColumn({ name: 'enrolled_at', type: 'timestamptz' })
  enrolledAt: Date;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ name: 'cancelled_by', type: 'uuid', nullable: true })
  cancelledBy: string | null;

  @Column({ name: 'due_date', type: 'timestamptz', nullable: true })
  dueDate: Date | null;

  @Column({ name: 'is_overdue', type: 'boolean', default: false })
  isOverdue: boolean;

  @Column({ name: 'overdue_flagged_at', type: 'timestamptz', nullable: true })
  overdueFlaggedAt: Date | null;

  @Column({ name: 'progress_percent', type: 'decimal', precision: 5, scale: 2, default: 0 })
  progressPercent: string;

  @Column({ name: 'lessons_completed_count', type: 'int', default: 0 })
  lessonsCompletedCount: number;

  @Column({ name: 'total_required_lessons', type: 'int', default: 0 })
  totalRequiredLessons: number;

  @Column({ name: 'current_lesson_id', type: 'uuid', nullable: true })
  currentLessonId: string | null;

  @Column({ name: 'last_accessed_at', type: 'timestamptz', nullable: true })
  lastAccessedAt: Date | null;

  @Column({ name: 'previous_enrolment_id', type: 'uuid', nullable: true })
  previousEnrolmentId: string | null;

  @Column({ name: 'preserve_prior_progress', type: 'boolean', default: false })
  preservePriorProgress: boolean;

  /** LF17: when "Send reminder" last sent the learner a notice (one per 24 hours), and by whom. */
  @Column({ name: 'last_reminded_at', type: 'timestamptz', nullable: true })
  lastRemindedAt: Date | null;

  @Column({ name: 'last_reminded_by', type: 'uuid', nullable: true })
  lastRemindedBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
