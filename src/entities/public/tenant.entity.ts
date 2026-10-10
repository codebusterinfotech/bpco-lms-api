// src/entities/public/tenant.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type TenantKind = 'paid' | 'enterprise' | 'sandbox' | 'demo';
/** BP-1.7: read_only is an old value, read as paused (see common/workspace-status). */
export type TenantStatus = 'trial' | 'active' | 'grace' | 'paused' | 'read_only' | 'suspended' | 'deleted';
export type TenantAuthMode = 'password_only' | 'google_only' | 'both';

/**
 * public.tenants — one row per workspace. Resolved from the request subdomain
 * by TenantMiddleware (see docs/01-backend-setup.md §4.2).
 */
@Entity({ schema: 'public', name: 'tenants' })
export class Tenant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Index()
  @Column({ type: 'varchar', length: 100, unique: true })
  subdomain: string;

  @Column({ name: 'schema_name', type: 'varchar', length: 100, unique: true })
  schemaName: string;

  // paid (Starter/Growth) | enterprise | sandbox (24h admin try) | demo
  @Column({ type: 'varchar', length: 20 })
  kind: TenantKind;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: TenantStatus;

  @Column({ name: 'plan_id', type: 'uuid', nullable: true })
  planId: string | null;

  // ISO 3166-1 alpha-2; drives suspicious login (§29.6)
  @Column({ name: 'billing_country', type: 'varchar', length: 2, default: 'IN' })
  billingCountry: string;

  // Branding mirrored here for pre-auth render (login page logo).
  @Column({ name: 'logo_url', type: 'text', nullable: true })
  logoUrl: string | null;

  @Column({ name: 'primary_color', type: 'varchar', length: 7, default: '#2563EB' })
  primaryColor: string;

  // Auth config (§6.8). On public so central login can read without opening tenant schema.
  @Column({ name: 'auth_mode', type: 'varchar', length: 20, default: 'both' })
  authMode: TenantAuthMode;

  // Sandbox/demo lifecycle
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  // Hard-delete deadline (sandbox: expires_at + 24h)
  @Column({ name: 'deletes_at', type: 'timestamptz', nullable: true })
  deletesAt: Date | null;

  // Suspension
  @Column({ name: 'trial_ends_at', type: 'timestamptz', nullable: true })
  trialEndsAt: Date | null;

  @Column({ name: 'grace_ends_at', type: 'timestamptz', nullable: true })
  graceEndsAt: Date | null;

  @Column({ name: 'paused_at', type: 'timestamptz', nullable: true })
  pausedAt: Date | null;

  /** trial_ended | payment_due | cancelled | refunded (BP-1.7). */
  @Column({ name: 'pause_reason', type: 'varchar', length: 20, nullable: true })
  pauseReason: string | null;

  /** BP-1.8 limits: empty = no limit (DEC-6, DEC-7). */
  @Column({ name: 'max_users', type: 'int', nullable: true })
  maxUsers: number | null;

  @Column({ name: 'storage_gb', type: 'int', nullable: true })
  storageGb: number | null;

  /** Feature flags; a missing flag = on (DEC-6). */
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  features: Record<string, boolean>;

  @Column({ name: 'users_warned_at', type: 'timestamptz', nullable: true })
  usersWarnedAt: Date | null;

  @Column({ name: 'storage_warned_at', type: 'timestamptz', nullable: true })
  storageWarnedAt: Date | null;

  @Column({ name: 'suspended_at', type: 'timestamptz', nullable: true })
  suspendedAt: Date | null;

  @Column({ name: 'suspended_reason', type: 'text', nullable: true })
  suspendedReason: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  /** Marketing order that created this workspace (BP-2.2); unique. */
  @Column({ name: 'order_id', type: 'varchar', length: 100, nullable: true })
  orderId: string | null;

  /** Deleted workspace: data and files are dropped after this time (BP-2.2, Q1 a). */
  @Column({ name: 'purge_after', type: 'timestamptz', nullable: true })
  purgeAfter: Date | null;

  @Column({ name: 'purged_at', type: 'timestamptz', nullable: true })
  purgedAt: Date | null;

  /** The workspace name before the purge freed it. */
  @Column({ name: 'deleted_name', type: 'varchar', length: 100, nullable: true })
  deletedName: string | null;
}
