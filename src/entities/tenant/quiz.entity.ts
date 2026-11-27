// src/entities/tenant/quiz.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** tenant.quizzes — quiz header + config (scope §11). */
@Entity({ name: 'quizzes' })
export class Quiz {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'course_id', type: 'uuid' })
  courseId: string;

  @Column({ name: 'lesson_id', type: 'uuid', nullable: true })
  lessonId: string | null;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'text', nullable: true })
  instructions: string | null;

  @Column({ name: 'pass_mark_percent', type: 'int', default: 70 })
  passMarkPercent: number;

  @Column({ name: 'randomise_question_order', type: 'boolean', default: false })
  randomiseQuestionOrder: boolean;

  @Column({ name: 'randomise_option_order', type: 'boolean', default: false })
  randomiseOptionOrder: boolean;

  @Column({ name: 'max_attempts', type: 'int', nullable: true })
  maxAttempts: number | null;

  @Column({ name: 'cooldown_hours', type: 'int', nullable: true })
  cooldownHours: number | null;

  @Column({ name: 'time_limit_minutes', type: 'int', nullable: true })
  timeLimitMinutes: number | null;

  @Column({ name: 'show_correct_answers', type: 'varchar', length: 20, default: 'always' })
  showCorrectAnswers: string;

  @Column({ name: 'show_explanations', type: 'boolean', default: true })
  showExplanations: boolean;

  @Column({ name: 'questions_per_screen', type: 'varchar', length: 10, default: 'one' })
  questionsPerScreen: string;

  /** OP160: a learner who passed may take the quiz again to improve their score (within max attempts). */
  @Column({ name: 'allow_retake_after_pass', type: 'boolean', default: false })
  allowRetakeAfterPass: boolean;

  @Column({ name: 'question_count', type: 'int', default: 0 })
  questionCount: number;

  @Column({ name: 'total_points', type: 'int', default: 0 })
  totalPoints: number;

  @Column({ name: 'attempt_count', type: 'int', default: 0 })
  attemptCount: number;

  @Column({ name: 'avg_score_percent', type: 'decimal', precision: 5, scale: 2, nullable: true })
  avgScorePercent: string | null;

  @Column({ name: 'pass_rate_percent', type: 'decimal', precision: 5, scale: 2, nullable: true })
  passRatePercent: string | null;

  @Column({ name: 'cached_most_missed_question_id', type: 'uuid', nullable: true })
  cachedMostMissedQuestionId: string | null;

  @Column({ name: 'cached_stats_last_recomputed_at', type: 'timestamptz', nullable: true })
  cachedStatsLastRecomputedAt: Date | null;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
