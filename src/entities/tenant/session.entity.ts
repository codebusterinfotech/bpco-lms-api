// src/entities/tenant/session.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type ClientPlatform = 'web' | 'android' | 'ios';
export type RevokedReason =
  | 'user_logout'
  | 'evicted_oldest'
  | 'user_revoked'
  | 'admin_revoked'
  | 'expired'
  | 'suspended'
  | 'email_changed'
  | 'user_deactivated'
  | 'password_changed_self'
  | 'password_set_by_admin'
  | 'refresh_reuse';
/** How the session was signed in (BP-1.3). Null on sessions from before it was recorded. */
/** 'sso': signed in from the client's own app (client copy, SW17). */
export type AuthMethod = 'password' | 'google' | 'sso';

/** tenant.sessions — 3 concurrent sessions per user, app-enforced (§29.2). */
@Entity({ name: 'sessions' })
export class Session {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'access_token_jti', type: 'varchar', length: 64, unique: true })
  accessTokenJti: string;

  @Column({ name: 'refresh_token_hash', type: 'varchar', length: 255, unique: true })
  refreshTokenHash: string;

  @Column({ name: 'client_platform', type: 'varchar', length: 20 })
  clientPlatform: ClientPlatform;

  @Column({ name: 'device_label', type: 'varchar', length: 255, nullable: true })
  deviceLabel: string | null;

  @Column({ name: 'ip_address', type: 'inet' })
  ipAddress: string;

  @Column({ name: 'ip_country', type: 'varchar', length: 2, nullable: true })
  ipCountry: string | null;

  @Column({ name: 'user_agent', type: 'text', nullable: true })
  userAgent: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'last_active_at', type: 'timestamptz', default: () => 'now()' })
  lastActiveAt: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ name: 'revoked_reason', type: 'varchar', length: 30, nullable: true })
  revokedReason: RevokedReason | null;

  @Column({ name: 'auth_method', type: 'varchar', length: 20, nullable: true })
  authMethod: AuthMethod | null;

  /** "Keep me signed in" was ticked (BP-1.4). */
  @Column({ type: 'boolean', default: true })
  persistent: boolean;

  @Column({ name: 'previous_refresh_hash', type: 'varchar', length: 255, nullable: true })
  previousRefreshHash: string | null;

  @Column({ name: 'rotated_at', type: 'timestamptz', nullable: true })
  rotatedAt: Date | null;
}
