// src/entities/tenant/designation.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * tenant.designations: the company's own list of designations (SW20, user 2026-12-26).
 * The column names follow the list the company gave: name, GShortcode, DGName, Hierarchy.
 * Filled once from `database/designations-seed.ts`.
 */
@Entity({ name: 'designations' })
export class Designation {
  /** The company's own id of the designation. Not made here, so both systems use the same number. */
  @PrimaryColumn({ type: 'int' })
  id: number;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ name: 'g_shortcode', type: 'varchar', length: 40, nullable: true })
  gShortcode: string | null;

  @Column({ name: 'dg_name', type: 'varchar', length: 160 })
  dgName: string;

  /** A number such as 2.1 or 13. Postgres gives it as text; sort by it in SQL, not in code. */
  @Column({ type: 'numeric' })
  hierarchy: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
