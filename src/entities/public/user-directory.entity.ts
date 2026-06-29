// src/entities/public/user-directory.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type DirectoryStatus = 'active' | 'locked' | 'deactivated' | 'pending_invite';

/**
 * public.user_directory — cross-tenant (email → tenant) lookup for central
 * login. One row per (email × tenant). Password hashes stay in tenant.users.
 */
@Entity({ schema: 'public', name: 'user_directory' })
export class UserDirectory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  email: string;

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
