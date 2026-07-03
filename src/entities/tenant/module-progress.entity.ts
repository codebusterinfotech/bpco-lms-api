// src/entities/tenant/module-progress.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** tenant.module_progress — per-module rollup for an enrolment (scope §14). */
@Entity({ name: 'module_progress' })
export class ModuleProgress {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'enrolment_id', type: 'uuid' })
  enrolmentId: string;

  @Column({ name: 'module_id', type: 'uuid' })
  moduleId: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'course_id', type: 'uuid' })
  courseId: string;

  @Column({ name: 'lessons_completed', type: 'int', default: 0 })
  lessonsCompleted: number;

  @Column({ name: 'total_required_lessons', type: 'int' })
  totalRequiredLessons: number;

  @Column({ type: 'varchar', length: 20, default: 'not_started' })
  status: string; // not_started | in_progress | completed

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
