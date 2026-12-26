// src/database/designations-seed.spec.ts
//
// SW20 (user 2026-12-26): the company's list of designations and the SQL that puts it into a
// workspace's `designations` table.
import { BPCO_DESIGNATIONS, designationValuesSql } from './designations-seed';
import { TENANT_MIGRATIONS } from './tenant-migrations';

describe('Designations list (SW20)', () => {
  it('DSG-U01 SW20 the list has the 27 designations the user gave, each id once', () => {
    const ids = BPCO_DESIGNATIONS.map((d) => d.id);
    expect(ids).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 24, 25, 27, 28, 29, 30, 31, 32, 33, 34]);
    expect(new Set(ids).size).toBe(27);
    for (const d of BPCO_DESIGNATIONS) {
      expect(d.name.trim()).toBe(d.name);
      expect(d.name.length).toBeGreaterThan(0);
      expect(d.dgName.trim()).toBe(d.dgName);
      expect(d.dgName.length).toBeGreaterThan(0);
      expect(Number.isFinite(d.hierarchy)).toBe(true);
    }
    // Only "Department Admin" came without a short code.
    expect(BPCO_DESIGNATIONS.filter((d) => d.gShortcode === null).map((d) => d.id)).toEqual([2]);
  });

  it('DSG-U02 SW20 the SQL writes a missing short code as NULL and keeps a quote in a name as text', () => {
    const sql = designationValuesSql([
      { id: 1, name: "Sant's helper", gShortcode: null, dgName: 'સંત', hierarchy: 2.5 },
      { id: 2, name: 'Plain', gShortcode: 'પી.', dgName: "x'); DROP TABLE users; --", hierarchy: 7 },
    ]);
    expect(sql).toBe(
      "(1, 'Sant''s helper', NULL, 'સંત', 2.5),\n" +
      "(2, 'Plain', 'પી.', 'x''); DROP TABLE users; --', 7)",
    );
  });

  it('DSG-U03 SW20 a row with a wrong id or hierarchy stops the build of the SQL', () => {
    const row = { id: 1, name: 'A', gShortcode: null, dgName: 'B', hierarchy: 1 };
    expect(() => designationValuesSql([{ ...row, id: 1.5 }])).toThrow(/id/);
    expect(() => designationValuesSql([{ ...row, hierarchy: Number.NaN }])).toThrow(/hierarchy/);
    expect(() => designationValuesSql([])).toThrow(/empty/);
  });

  it('DSG-U04 SW20 the workspace migration makes the table and fills it only when it is empty', () => {
    const ddl = TENANT_MIGRATIONS.find((m) => m.name === 'sw20-designations')!.ddl('tenant_x');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS "tenant_x".designations');
    expect(ddl).toContain('WHERE NOT EXISTS (SELECT 1 FROM "tenant_x".designations)');
    expect(ddl).toContain("(34, 'Coordinator Balika', 'GBZ', 'Coordinator Balika', 3.1)");
  });
});
