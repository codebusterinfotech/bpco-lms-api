// src/entities/tenant/enrolment-intent.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * tenant.enrolment_intents — audit trail of every assignment request, including
 * skipped duplicates (scope §14). One row per (user, request).
 */
@Entity({ name: 'enrolment_intents' })
export class EnrolmentIntent {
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

  @Column({ name: 'requested_by', type: 'uuid', nullable: true })
  requestedBy: string | null;

  @Column({ name: 'requested_due_date', type: 'timestamptz', nullable: true })
  requestedDueDate: Date | null;

  // DB CHECK: created | updated_due_date | skipped_duplicate | skipped_unenrolled_user
  @Column({ type: 'varchar', length: 20 })
  resolution: string;

  @Column({ name: 'resulting_enrolment_id', type: 'uuid', nullable: true })
  resultingEnrolmentId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
