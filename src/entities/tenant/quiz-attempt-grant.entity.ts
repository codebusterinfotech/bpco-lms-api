// src/entities/tenant/quiz-attempt-grant.entity.ts
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * tenant.quiz_attempt_grants — OP160 (user 3a) "Give one more attempt": each row adds one attempt
 * to the quiz's limit for that enrolment. A grant made after the last attempt also lifts the cooldown.
 */
@Entity({ name: 'quiz_attempt_grants' })
export class QuizAttemptGrant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'quiz_id', type: 'uuid' })
  quizId: string;

  @Column({ name: 'enrolment_id', type: 'uuid' })
  enrolmentId: string;

  @Column({ name: 'granted_by', type: 'uuid', nullable: true })
  grantedBy: string | null;

  @Column({ name: 'granted_at', type: 'timestamptz', default: () => 'now()' })
  grantedAt: Date;
}
