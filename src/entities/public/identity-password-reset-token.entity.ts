// src/entities/public/identity-password-reset-token.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * public.identity_password_reset_tokens — single-use reset tokens for a
 * person's login. One reset sets the password for every workspace (DEC-23).
 * Only the SHA-256 of the token is stored.
 */
@Entity({ schema: 'public', name: 'identity_password_reset_tokens' })
export class IdentityPasswordResetToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'identity_id', type: 'uuid' })
  identityId: string;

  @Column({ name: 'token_hash', type: 'varchar', length: 255, unique: true })
  tokenHash: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
