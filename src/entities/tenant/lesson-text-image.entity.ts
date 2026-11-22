// src/entities/tenant/lesson-text-image.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** tenant.lesson_text_images — LF40: one row per image uploaded into a text lesson. */
@Entity({ name: 'lesson_text_images' })
export class LessonTextImage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'lesson_id', type: 'uuid' })
  lessonId: string;

  /** What the upload returned (a CDN address, /api/v1/media/<key> or /uploads/<key>). */
  @Column({ name: 'storage_key', type: 'varchar', length: 500 })
  storageKey: string;

  @Column({ name: 'file_size_bytes', type: 'bigint', default: 0 })
  fileSizeBytes: string;

  /**
   * OP79: when a save left this picture out of the lesson's text (NULL = in the text, or not
   * saved yet). Not counted in storage while set; removed from Bunny after 7 days.
   */
  @Column({ name: 'unused_since', type: 'timestamptz', nullable: true })
  unusedSince: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
