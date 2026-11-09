// src/entities/tenant/department.entity.ts
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** tenant.departments — flat, tenant-defined (§10.2). */
@Entity({ name: 'departments' })
export class Department {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // LF69: unique among active departments only (partial index idx_departments_name_active).
  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ name: 'short_code', type: 'varchar', length: 20, nullable: true })
  shortCode: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'department_head_id', type: 'uuid', nullable: true })
  departmentHeadId: string | null;

  @Column({ name: 'user_count', type: 'int', default: 0 })
  userCount: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  /** LF69: set when an admin deletes the department; TypeORM reads skip it from then on. */
  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
