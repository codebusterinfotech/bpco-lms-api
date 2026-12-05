// src/entities/tenant/lesson-external-link.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/** OP184: the button label when the admin leaves it blank (also the column default, op184 migration). */
export const DEFAULT_LINK_BUTTON_LABEL = 'Open resource';

/** tenant.lesson_external_link — 1:1 with an external-link lesson (scope §12.8). */
@Entity({ name: 'lesson_external_link' })
export class LessonExternalLink {
  @PrimaryColumn({ name: 'lesson_id', type: 'uuid' })
  lessonId: string;

  @Column({ name: 'external_url', type: 'text' })
  externalUrl: string;

  @Column({ name: 'button_label', type: 'varchar', length: 100, default: DEFAULT_LINK_BUTTON_LABEL })
  buttonLabel: string;

  @Column({ name: 'short_description', type: 'text', nullable: true })
  shortDescription: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
