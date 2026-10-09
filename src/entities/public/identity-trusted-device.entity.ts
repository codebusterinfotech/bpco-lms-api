// src/entities/public/identity-trusted-device.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * public.identity_trusted_devices — "Trust this device" (DEC-24). A browser
 * that passed the 2FA code with the box ticked holds a random token in a
 * host-only cookie (so trust is per workspace address); only its SHA-256 is
 * stored. All of a person's devices are revoked when the password changes,
 * 2FA is turned off, or a 2FA reset completes.
 */
@Entity({ schema: 'public', name: 'identity_trusted_devices' })
export class IdentityTrustedDevice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'identity_id', type: 'uuid' })
  identityId: string;

  /** The workspace this browser is trusted for (trust is per workspace, DEC-24). */
  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'token_hash', type: 'char', length: 64, unique: true })
  tokenHash: string;

  @Column({ name: 'user_agent', type: 'text', nullable: true })
  userAgent: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'last_used_at', type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;
}
