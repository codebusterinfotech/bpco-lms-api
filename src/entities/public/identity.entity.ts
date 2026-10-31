// src/entities/public/identity.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { emailTransformer } from '../../common/crypto/email-crypto';

export type IdentityStatus = 'active' | 'disabled';

/**
 * public.identities — one row per person (email), shared by every workspace
 * the person belongs to (DEC-23). Holds the login: password, 2FA, lockout.
 * Workspace membership (roles, profile, status) stays in each tenant's users.
 *
 * Like tenant users, the email is never stored in plaintext: `emailHash` is
 * the look-up key and `email` is transparently encrypted into `email_enc`.
 */
@Entity({ schema: 'public', name: 'identities' })
export class Identity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'email_hash', type: 'char', length: 64, unique: true })
  emailHash: string;

  /** Decrypted on read, encrypted on write. NOT usable in a WHERE clause. */
  @Column({ name: 'email_enc', type: 'text', transformer: emailTransformer })
  email: string;

  @Column({ name: 'password_hash', type: 'varchar', length: 255, nullable: true })
  passwordHash: string | null;

  @Column({ name: 'password_changed_at', type: 'timestamptz', nullable: true })
  passwordChangedAt: Date | null;

  @Column({ name: 'must_change_password', type: 'boolean', default: false })
  mustChangePassword: boolean;

  /**
   * The password or email came from a workspace admin and the owner of the email
   * has not proved it (SEC38). Such a login stays in that workspace: before it
   * joins another one, its password and 2FA are cleared.
   */
  @Column({ name: 'email_unproven', type: 'boolean', default: false })
  emailUnproven: boolean;

  // ---- TOTP second factor ---------------------------------------------------
  /** AES-GCM encrypted base32 seed. Set at setup, before confirmation. */
  @Column({ name: 'totp_secret_enc', type: 'text', nullable: true })
  totpSecretEnc: string | null;

  /** Non-null once a valid code confirmed the enrolment: the "2FA is on" flag. */
  @Column({ name: 'totp_enabled_at', type: 'timestamptz', nullable: true })
  totpEnabledAt: Date | null;

  /** SHA-256 hashes of the unused one-time recovery codes. */
  @Column({ name: 'totp_recovery_codes', type: 'jsonb', nullable: true })
  totpRecoveryCodes: string[] | null;

  /** Last accepted time step: blocks replaying a code inside its own window. */
  @Column({ name: 'totp_last_step', type: 'bigint', nullable: true })
  totpLastStep: string | null;

  // ---- self-serve 2FA reset (lost phone + lost codes), DEC-24 --------------
  @Column({ name: 'totp_reset_requested_at', type: 'timestamptz', nullable: true })
  totpResetRequestedAt: Date | null;

  /** When set, 2FA is removed at this time unless the person cancels first. */
  @Column({ name: 'totp_reset_at', type: 'timestamptz', nullable: true })
  totpResetAt: Date | null;

  /** SHA-256 of the cancel token emailed to the person. */
  @Column({ name: 'totp_reset_cancel_hash', type: 'varchar', length: 64, nullable: true })
  totpResetCancelHash: string | null;

  // ---- temporary lockout after wrong passwords (per person) -----------------
  @Column({ name: 'failed_login_count', type: 'int', default: 0 })
  failedLoginCount: number;

  @Column({ name: 'last_failed_login_at', type: 'timestamptz', nullable: true })
  lastFailedLoginAt: Date | null;

  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;

  /** `disabled` blocks the person in every workspace (super admin, later UI). */
  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: IdentityStatus;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  /** The workspace last entered; app. goes straight there (BP-2.3, Q1 a). */
  @Column({ name: 'last_tenant_id', type: 'uuid', nullable: true })
  lastTenantId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
