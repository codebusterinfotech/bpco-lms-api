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
 * tenant.users — a person's MEMBERSHIP in this workspace: profile, department,
 * manager, roles (user_roles) and status here. The login itself (password,
 * Google, 2FA, lockout) lives in public.identities, linked by `identityId`
 * (DEC-23). The old login columns still exist in the table but are no longer
 * mapped, read or written (dropped in a later cleanup).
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

  /** public.identities.id: the person's shared login (DEC-23). */
  @Column({ name: 'identity_id', type: 'uuid', nullable: true })
  identityId: string | null;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  designation: string | null;

  @Column({ name: 'employee_id', type: 'varchar', length: 100, nullable: true })
  employeeId: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  mobile: string | null;

  /** SW45: 'male' or 'female' (the database checks it); null = not known. The column came with SW31. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  gender: 'male' | 'female' | null;

  @Column({ name: 'joining_date', type: 'date', nullable: true })
  joiningDate: string | null;

  @Column({ name: 'avatar_url', type: 'text', nullable: true })
  avatarUrl: string | null;

  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId: string | null;

  @Column({ name: 'manager_id', type: 'uuid', nullable: true })
  managerId: string | null;

  /** Status in THIS workspace. 'locked' = locked by this workspace's admin. */
  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: UserStatus;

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
