// src/entities/tenant/lesson-image-gallery.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/** tenant.lesson_image_gallery — 1:1 gallery container; images live separately. */
@Entity({ name: 'lesson_image_gallery' })
export class LessonImageGallery {
  @PrimaryColumn({ name: 'lesson_id', type: 'uuid' })
  lessonId: string;

  @Column({ name: 'image_count', type: 'int', default: 0 })
  imageCount: number;

  /** Minimum number of images a learner must view to complete; null = no minimum. */
  @Column({ name: 'min_images_viewed', type: 'int', nullable: true })
  minImagesViewed: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
