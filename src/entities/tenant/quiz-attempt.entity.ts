// src/entities/tenant/quiz-attempt.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** tenant.quiz_attempts — one learner attempt of a quiz (scope §13.4). */
@Entity({ name: 'quiz_attempts' })
export class QuizAttempt {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'quiz_id', type: 'uuid' })
  quizId: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'enrolment_id', type: 'uuid' })
  enrolmentId: string;

  @Column({ name: 'attempt_number', type: 'int' })
  attemptNumber: number;

  @Column({ name: 'total_questions', type: 'int' })
  totalQuestions: number;

  @Column({ name: 'total_points', type: 'int' })
  totalPoints: number;

  @Column({ name: 'pass_mark_percent', type: 'int' })
  passMarkPercent: number;

  // OP152: decimal (partial credit gives part points); Postgres returns it as text, read with Number().
  @Column({ name: 'earned_points', type: 'decimal', precision: 8, scale: 2, default: 0 })
  earnedPoints: string;

  @Column({ name: 'correct_count', type: 'int', default: 0 })
  correctCount: number;

  @Column({ name: 'score_percent', type: 'decimal', precision: 5, scale: 2, nullable: true })
  scorePercent: string | null;

  @Column({ type: 'boolean', nullable: true })
  passed: boolean | null;

  @Column({ type: 'varchar', length: 15, default: 'in_progress' })
  status: string; // in_progress | submitted | abandoned | timed_out

  @CreateDateColumn({ name: 'started_at', type: 'timestamptz' })
  startedAt: Date;

  @Column({ name: 'submitted_at', type: 'timestamptz', nullable: true })
  submittedAt: Date | null;

  @Column({ name: 'time_spent_seconds', type: 'int', nullable: true })
  timeSpentSeconds: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
