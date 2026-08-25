// src/entities/tenant/user.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { emailTransformer } from '../../common/crypto/email-crypto';

export type UserStatus = 'active' | 'locked' | 'deactivated' | 'pending_invite';

/**
 * tenant.users — email identity; password hash is the single source of truth.
 *
 * The address itself is never stored in plaintext: `email` is transparently
 * AES-GCM encrypted into `email_enc`, and `emailHash` (HMAC) is the only
 * look-up key. Never filter on `email` — see common/crypto/email-crypto.ts.
 */
@Entity({ name: 'users' })
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Decrypted on read, encrypted on write. NOT usable in a WHERE clause. */
  @Column({ name: 'email_enc', type: 'text', transformer: emailTransformer })
  email: string;

  /** HMAC-SHA256 of the normalised email — the unique, indexed look-up key. */
  @Column({ name: 'email_hash', type: 'char', length: 64, unique: true })
  emailHash: string;

  @Column({ name: 'password_hash', type: 'varchar', length: 255, nullable: true })
  passwordHash: string | null;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  designation: string | null;

  @Column({ name: 'employee_id', type: 'varchar', length: 100, nullable: true })
  employeeId: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  mobile: string | null;

  @Column({ name: 'joining_date', type: 'date', nullable: true })
  joiningDate: string | null;

  @Column({ name: 'avatar_url', type: 'text', nullable: true })
  avatarUrl: string | null;

  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId: string | null;

  @Column({ name: 'manager_id', type: 'uuid', nullable: true })
  managerId: string | null;

  @Column({ name: 'google_id', type: 'varchar', length: 255, nullable: true })
  googleId: string | null;

  // ---- TOTP second factor (admin login) -------------------------------------
  /** AES-GCM encrypted base32 seed. Set at setup, before confirmation. */
  @Column({ name: 'totp_secret_enc', type: 'text', nullable: true })
  totpSecretEnc: string | null;

  /** Non-null once a valid code confirmed the enrolment — this is the "2FA is on" flag. */
  @Column({ name: 'totp_enabled_at', type: 'timestamptz', nullable: true })
  totpEnabledAt: Date | null;

  /** SHA-256 hashes of the unused one-time recovery codes. */
  @Column({ name: 'totp_recovery_codes', type: 'jsonb', nullable: true })
  totpRecoveryCodes: string[] | null;

  /** Last accepted time step — blocks replaying a code inside its own window. */
  @Column({ name: 'totp_last_step', type: 'bigint', nullable: true })
  totpLastStep: string | null;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: UserStatus;

  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;

  @Column({ name: 'lock_reason', type: 'varchar', length: 50, nullable: true })
  lockReason: string | null;

  @Column({ name: 'failed_login_count', type: 'int', default: 0 })
  failedLoginCount: number;

  @Column({ name: 'last_failed_login_at', type: 'timestamptz', nullable: true })
  lastFailedLoginAt: Date | null;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  @Column({ name: 'last_login_country', type: 'varchar', length: 2, nullable: true })
  lastLoginCountry: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ name: 'invited_by', type: 'uuid', nullable: true })
  invitedBy: string | null;

  @Column({ name: 'invite_accepted_at', type: 'timestamptz', nullable: true })
  inviteAcceptedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
