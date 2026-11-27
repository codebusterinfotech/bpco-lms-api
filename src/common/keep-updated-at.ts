/**
 * OP142: TypeORM's `update()` sets an `@UpdateDateColumn` to now unless the update sets that
 * column itself. Pass `updatedAt: KEEP_UPDATED_AT` on writes that are not real edits (a reorder
 * changes only the position), so the row keeps its own "updated" time.
 */
export const KEEP_UPDATED_AT = (): string => 'updated_at';
