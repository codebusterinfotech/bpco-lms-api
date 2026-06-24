// src/entities/tenant/user-role.entity.ts
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type RoleName = 'tenant_admin' | 'manager' | 'instructor' | 'learner';

/** tenant.user_roles — multi-role per user (§7.3). */
@Entity({ name: 'user_roles' })
export class UserRole {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 20 })
  role: RoleName;

  @Column({ name: 'assigned_by', type: 'uuid', nullable: true })
  assignedBy: string | null;

  @Column({ name: 'assigned_at', type: 'timestamptz', default: () => 'now()' })
  assignedAt: Date;
}
