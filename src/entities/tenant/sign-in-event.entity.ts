// src/entities/tenant/sign-in-event.entity.ts
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * OP71 (DEC-186): one row per sign-in or account security event in this workspace, shown on
 * the admin Audit log "Sign-in activity" tab. Kept apart from audit_logs (changes) on purpose:
 * many more rows, other columns, and a shorter keep time (1 year). Replaced the older
 * failed_login_attempts table, whose rows were copied in (event 'sign_in', result 'failed').
 */
export type SignInEventType =
  | 'sign_in' //                     every sign-in try (method says how), success or failed
  | 'account_locked' //              too many wrong passwords
  | 'sign_out' //                    this device
  | 'sign_out_all' //                every device
  | 'session_ended' //               ended by us (unsafe token, password change, deactivated…)
  | 'password_reset_requested' //    forgot password link asked for
  | 'password_reset' //              new password set from the link
  | 'password_change_code_sent' //   own change: emailed code asked for
  | 'password_changed' //            own change confirmed (wrong code = failed)
  | 'two_factor_verify' //           code at sign-in (wrong code = failed)
  | 'two_factor_setup' //            enrolment started
  | 'two_factor_enabled'
  | 'two_factor_disabled'
  | 'recovery_codes_new'
  | 'two_factor_reset_requested'
  | 'two_factor_reset_confirmed'
  | 'two_factor_reset_cancelled'
  | 'two_factor_reset_approved' //   approved by ElevityHub support
  | 'two_factor_reset_done';

export type SignInResult = 'success' | 'failed';

/** Failure reasons. The first five are the ones failed_login_attempts used. */
export type SignInFailReason =
  | 'wrong_password'
  | 'no_user'
  | 'locked'
  | 'wrong_auth_method'
  | 'google_email_mismatch'
  | 'captcha'
  | 'deactivated'
  | 'invite_pending'
  | 'workspace_blocked'
  | 'wrong_code'
  | 'expired_code'
  | 'token_reuse';

/** How the person signed in. 'portal' = "Open workspace" from account.elevityhub.com. 'sso' = from the client's own app (SW17). */
export type SignInMethod = 'password' | 'google' | 'portal' | 'switch' | 'code' | 'recovery_code' | 'link' | 'sso';

/** Which sign-in page: this workspace's own address, or app.elevityhub.com. */
export type SignInSource = 'workspace' | 'central';

@Entity({ name: 'sign_in_events' })
export class SignInEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'occurred_at', type: 'timestamptz', default: () => 'now()' })
  occurredAt: Date;

  /** Null when the email is not a member of this workspace. */
  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  /** Masked (jo•••@example.com), never the full address. */
  @Column({ name: 'email_masked', type: 'varchar', length: 255, nullable: true })
  emailMasked: string | null;

  @Column({ name: 'email_hash', type: 'char', length: 64, nullable: true })
  emailHash: string | null;

  @Column({ type: 'varchar', length: 40 })
  event: SignInEventType;

  @Column({ type: 'varchar', length: 10 })
  result: SignInResult;

  @Column({ type: 'varchar', length: 40, nullable: true })
  reason: SignInFailReason | string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  method: SignInMethod | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  source: SignInSource | null;

  /** Wrong-password count of the login at this try (sign_in failures only). */
  @Column({ name: 'attempt_no', type: 'int', nullable: true })
  attemptNo: number | null;

  @Column({ name: 'session_id', type: 'uuid', nullable: true })
  sessionId: string | null;

  /** Saved, never sent to the workspace (DEC-186: super admin view only). */
  @Column({ name: 'ip_address', type: 'inet', nullable: true })
  ipAddress: string | null;

  @Column({ name: 'user_agent', type: 'text', nullable: true })
  userAgent: string | null;

  @Column({ type: 'jsonb', nullable: true })
  details: Record<string, unknown> | null;
}
