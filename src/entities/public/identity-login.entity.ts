// src/entities/public/identity-login.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** `google` today; `saml` / `oidc` / `microsoft` when enterprise SSO is added. */
export type IdentityLoginProvider = 'google' | 'saml' | 'oidc' | 'microsoft';

/**
 * public.identity_logins — external sign-in methods linked to an identity.
 * `tenantId` NULL = valid in every workspace (Google); set = only in that
 * workspace (a company's own SSO). See docs/design/BP-1.2 §2.1b, §2.5.
 */
@Entity({ schema: 'public', name: 'identity_logins' })
export class IdentityLogin {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'identity_id', type: 'uuid' })
  identityId: string;

  @Column({ type: 'varchar', length: 30 })
  provider: IdentityLoginProvider;

  /** The provider's stable user id (Google `sub`). */
  @Column({ type: 'varchar', length: 255 })
  subject: string;

  @Column({ name: 'tenant_id', type: 'uuid', nullable: true })
  tenantId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'last_used_at', type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null;
}
