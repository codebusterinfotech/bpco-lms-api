// src/entities/tenant/failed-login-attempt.entity.ts
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type FailedLoginReason =
  | 'wrong_password'
  | 'no_user'
  | 'locked'
  | 'wrong_auth_method'
  | 'google_email_mismatch';

/** tenant.failed_login_attempts — audit trail for lockout logic (§29.8). */
@Entity({ name: 'failed_login_attempts' })
export class FailedLoginAttempt {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ name: 'ip_address', type: 'inet', nullable: true })
  ipAddress: string | null;

  @Column({ name: 'user_agent', type: 'text', nullable: true })
  userAgent: string | null;

  @Column({ type: 'varchar', length: 30 })
  reason: FailedLoginReason;

  @Column({ name: 'attempted_at', type: 'timestamptz', default: () => 'now()' })
  attemptedAt: Date;
}
