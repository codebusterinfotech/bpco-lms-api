// src/entities/tenant/quiz-attempt-flag.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** tenant.quiz_attempt_flags — "flagged for review" marks (M4 §7). */
@Entity({ name: 'quiz_attempt_flags' })
export class QuizAttemptFlag {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'attempt_id', type: 'uuid' })
  attemptId: string;

  @Column({ name: 'question_id', type: 'uuid' })
  questionId: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
