// src/entities/tenant/place.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** The levels of the company's places, from the top down. */
export const PLACE_TYPES = ['department', 'region', 'zone', 'xetra', 'mandal'] as const;
export type PlaceType = (typeof PLACE_TYPES)[number];

/**
 * tenant.place_master: the company's own tree of places (SW30, user 2026-12-28), each with its type.
 * A department holds regions, a region zones, a zone xetras, a xetra mandals. Filled by the command
 * `npm run places:import` from the company's list; the list itself is not in this repo.
 */
@Entity({ name: 'place_master' })
export class Place {
  /** The company's own id of the place (LocationID). Not made here, so both systems use the same number. */
  @PrimaryColumn({ type: 'int' })
  id: number;

  @Column({ type: 'varchar', length: 20 })
  type: PlaceType;

  /** The company's finer kind (Location_Type). It differs from the type for a mandal only: BSC, BSS or Shishu Mandal. */
  @Column({ type: 'varchar', length: 40 })
  kind: string;

  @Column({ type: 'varchar', length: 160 })
  name: string;

  /** The name in Gujarati. */
  @Column({ name: 'name_g', type: 'varchar', length: 160, nullable: true })
  nameG: string | null;

  /** Purush = male, Mahila = female. */
  @Column({ type: 'varchar', length: 10 })
  wing: 'male' | 'female';

  /** The place one level up; empty for a department. */
  @Column({ name: 'parent_id', type: 'int', nullable: true })
  parentId: number | null;

  /** Place in the tree: everything inside a place has lft and rgt between those of the place. */
  @Column({ type: 'int' })
  lft: number;

  @Column({ type: 'int' })
  rgt: number;

  @Column({ name: 'is_pr_mandal', type: 'boolean', default: false })
  isPrMandal: boolean;

  /** The company's register number (MRegNo). Not unique in their list. */
  @Column({ name: 'reg_no', type: 'varchar', length: 40, nullable: true })
  regNo: string | null;

  /** The order of the xetras in the company's printed lists. Postgres gives it as text. */
  @Column({ name: 'print_order', type: 'numeric', nullable: true })
  printOrder: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
