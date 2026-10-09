// src/entities/public/user-directory.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { emailTransformer } from '../../common/crypto/email-crypto';

export type DirectoryStatus = 'active' | 'locked' | 'deactivated' | 'pending_invite';

/**
 * public.user_directory — cross-tenant (email → tenant) lookup for central
 * login. One row per (person × tenant): the membership index. The login
 * itself lives in public.identities (DEC-23).
 *
 * Emails are stored the same way as tenant.users: `emailHash` (HMAC) is the
 * look-up key, `email` is transparently encrypted into `email_enc`.
 */
@Entity({ schema: 'public', name: 'user_directory' })
export class UserDirectory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Decrypted on read, encrypted on write. NOT usable in a WHERE clause. */
  @Column({ name: 'email_enc', type: 'text', transformer: emailTransformer })
  email: string;

  /** HMAC-SHA256 of the normalised email — the look-up key (unique per tenant). */
  @Column({ name: 'email_hash', type: 'char', length: 64 })
  emailHash: string;

  /** public.identities.id of the person. */
  @Column({ name: 'identity_id', type: 'uuid', nullable: true })
  identityId: string | null;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'tenant_user_id', type: 'uuid' })
  tenantUserId: string;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: DirectoryStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
