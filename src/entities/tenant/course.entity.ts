// src/entities/tenant/course.entity.ts
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type CourseStatus = 'draft' | 'published' | 'archived';

/**
 * tenant.courses — course header + config (scope §2). `cover_image_url` stores a
 * Bunny Storage key, not a URL (naming reconciliation, scope §3). search_vector
 * is intentionally unmapped (managed by M8 FTS).
 */
@Entity({ name: 'courses' })
export class Course {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'varchar', length: 150, unique: true })
  slug: string;

  @Column({ name: 'cover_image_url', type: 'text', nullable: true })
  coverImageStorageKey: string | null;

  /** Square thumbnail (1:1), complements the 16:9 cover. */
  @Column({ name: 'thumbnail_url', type: 'text', nullable: true })
  thumbnailStorageKey: string | null;

  @Column({ name: 'short_description', type: 'varchar', length: 240 })
  shortDescription: string;

  @Column({ name: 'full_description', type: 'text', nullable: true })
  fullDescription: string | null;

  @Column({ name: 'full_description_plain', type: 'text', nullable: true })
  fullDescriptionPlain: string | null;

  @Column({ name: 'category_id', type: 'uuid', nullable: true })
  categoryId: string | null;

  @Column({ name: 'estimated_duration_minutes', type: 'int', nullable: true })
  estimatedDurationMinutes: number | null;

  @Column({ type: 'varchar', length: 15, default: 'draft' })
  status: CourseStatus;

  /** Manual display order for the admin "Custom order" sort (drag-to-reorder). */
  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @Column({ name: 'archived_at', type: 'timestamptz', nullable: true })
  archivedAt: Date | null;

  @Column({ name: 'drip_mode', type: 'varchar', length: 30, default: 'free' })
  dripMode: string;

  @Column({ name: 'schedule_granularity', type: 'varchar', length: 15, nullable: true })
  scheduleGranularity: string | null;

  @Column({ name: 'schedule_date_mode', type: 'varchar', length: 20, nullable: true })
  scheduleDateMode: string | null;

  // OP185 (batch 6): course_start_date, course_cadence_days, completion_quiz_id,
  // certificate_trigger and certificate_quiz_id were never used and are dropped
  // (tenant migration op185-drop-unused-course-fields).

  // M6: course-completion certificate config. OP175: the one certificate switch.
  @Column({ name: 'issues_certificate', type: 'boolean', default: true })
  issuesCertificate: boolean;

  @Column({ name: 'certificate_template_override_title', type: 'varchar', length: 120, nullable: true })
  certificateTemplateOverrideTitle: string | null;

  @Column({ name: 'certificate_template_override_subtitle', type: 'varchar', length: 200, nullable: true })
  certificateTemplateOverrideSubtitle: string | null;

  @Column({ name: 'certificate_signatory_override_id', type: 'uuid', nullable: true })
  certificateSignatoryOverrideId: string | null;

  @Column({ name: 'signatory_name_override', type: 'varchar', length: 255, nullable: true })
  signatoryNameOverride: string | null;

  @Column({ name: 'signatory_title_override', type: 'varchar', length: 255, nullable: true })
  signatoryTitleOverride: string | null;

  @Column({ name: 'signatory_image_url_override', type: 'text', nullable: true })
  signatoryImageUrlOverride: string | null;

  @Column({ name: 'default_due_date_offset_days', type: 'int', nullable: true })
  defaultDueDateOffsetDays: number | null;

  @Column({ name: 'validity_period_days', type: 'int', nullable: true })
  validityPeriodDays: number | null;

  @Column({ name: 're_enrolment_policy', type: 'varchar', length: 20, default: 'none' })
  reEnrolmentPolicy: string;

  /** SEC69: what a cancelled or expired enrolment can still open (see CLOSED_ACCESS_MODES). */
  @Column({ name: 'closed_access', type: 'varchar', length: 20, default: 'completed_only' })
  closedAccess: string;

  /**
   * SW24: the genders the course is for ('male', 'female'); empty means everyone. The designations
   * it is for are rows of course_designations (no entity; the course service reads and writes them).
   */
  @Column({ name: 'audience_genders', type: 'varchar', length: 10, array: true, default: () => "'{}'" })
  audienceGenders: string[];

  @Column({ name: 'storage_bytes', type: 'bigint', default: 0 })
  storageBytes: string;

  @Column({ name: 'module_count', type: 'int', default: 0 })
  moduleCount: number;

  @Column({ name: 'lesson_count', type: 'int', default: 0 })
  lessonCount: number;

  @Column({ name: 'enrolment_count', type: 'int', default: 0 })
  enrolmentCount: number;

  @Column({ name: 'completion_count', type: 'int', default: 0 })
  completionCount: number;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId: string;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  /**
   * Soft delete. Distinct from `archived`, which keeps the course visible and
   * read-only; a deleted course disappears from the admin entirely and its
   * modules and lessons are soft-deleted with it, so their Bunny videos enter
   * the retention window rather than being orphaned.
   */
  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
