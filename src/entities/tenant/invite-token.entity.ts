// src/entities/tenant/invite-token.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * tenant.invite_tokens — invite-link tokens (api-spec §A). Dual-hash like
 * sessions/password_reset_tokens: SHA-256 lookup hash (indexed) + bcrypt verify.
 * 7-day TTL; superseded by a resend (invalidated_at) or consumed (used_at).
 */
@Entity({ name: 'invite_tokens' })
export class InviteToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'token_hash', type: 'varchar', length: 255 })
  tokenHash: string;

  @Column({ name: 'token_lookup_hash', type: 'varchar', length: 64 })
  tokenLookupHash: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @Column({ name: 'invalidated_at', type: 'timestamptz', nullable: true })
  invalidatedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string;
}
