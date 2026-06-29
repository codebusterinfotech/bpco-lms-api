// src/entities/tenant/lesson-text.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/** tenant.lesson_text — 1:1 with a text lesson (scope §12.4). */
@Entity({ name: 'lesson_text' })
export class LessonText {
  @PrimaryColumn({ name: 'lesson_id', type: 'uuid' })
  lessonId: string;

  @Column({ name: 'content_html', type: 'text' })
  contentHtml: string;

  @Column({ name: 'auto_complete_on_scroll', type: 'boolean', default: true })
  autoCompleteOnScroll: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
