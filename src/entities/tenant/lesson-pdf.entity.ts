// src/entities/tenant/lesson-pdf.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/** tenant.lesson_pdf — 1:1 with a PDF lesson (scope §12.2). */
@Entity({ name: 'lesson_pdf' })
export class LessonPdf {
  @PrimaryColumn({ name: 'lesson_id', type: 'uuid' })
  lessonId: string;

  @Column({ name: 'storage_key', type: 'varchar', length: 500 })
  storageKey: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255 })
  fileName: string;

  @Column({ name: 'file_size_bytes', type: 'bigint' })
  fileSizeBytes: string;

  @Column({ name: 'page_count', type: 'int', nullable: true })
  pageCount: number | null;

  @Column({ name: 'thumbnail_url', type: 'text', nullable: true })
  thumbnailUrl: string | null;

  @Column({ name: 'auto_complete_on_last_page', type: 'boolean', default: true })
  autoCompleteOnLastPage: boolean;

  /** Minimum number of pages a learner must read to complete; null = no minimum. */
  @Column({ name: 'min_pages_read', type: 'int', nullable: true })
  minPagesRead: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
