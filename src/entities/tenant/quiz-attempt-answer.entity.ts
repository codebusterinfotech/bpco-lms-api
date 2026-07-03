// src/entities/tenant/quiz-attempt-answer.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** tenant.quiz_attempt_answers — a learner's answer to one question (scope §13.7). */
@Entity({ name: 'quiz_attempt_answers' })
export class QuizAttemptAnswer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'attempt_id', type: 'uuid' })
  attemptId: string;

  @Column({ name: 'question_id', type: 'uuid' })
  questionId: string;

  @Column({ name: 'selected_option_ids', type: 'uuid', array: true, default: () => "'{}'" })
  selectedOptionIds: string[];

  @Column({ name: 'is_correct', type: 'boolean', nullable: true })
  isCorrect: boolean | null;

  @Column({ name: 'points_earned', type: 'decimal', precision: 8, scale: 2, nullable: true })
  pointsEarned: string | null;

  @CreateDateColumn({ name: 'answered_at', type: 'timestamptz' })
  answeredAt: Date;
}
