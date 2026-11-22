// src/entities/all-entities.spec.ts
// OP98: the data source lists entities by import (ALL_ENTITIES). A new *.entity.ts file that is
// not added there would be unknown to TypeORM wherever it is not registered by a module.
import { readdirSync } from 'fs';
import { join } from 'path';
import { ALL_ENTITIES } from './all-entities';

const entityFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? entityFiles(join(dir, e.name)) : e.name.endsWith('.entity.ts') ? [join(dir, e.name)] : [],
  );

describe('ALL_ENTITIES (OP98)', () => {
  const files = entityFiles(__dirname);

  it('AE-01 holds the entity class of every *.entity.ts file', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const classes = Object.values(require(file) as Record<string, unknown>).filter((v) => typeof v === 'function');
      expect({ file, listed: classes.some((c) => ALL_ENTITIES.includes(c as never)) }).toEqual({ file, listed: true });
    }
  });

  it('AE-02 has no class twice and nothing that is not an entity file', () => {
    expect(new Set(ALL_ENTITIES).size).toBe(ALL_ENTITIES.length);
    expect(ALL_ENTITIES.length).toBe(files.length);
  });
});
