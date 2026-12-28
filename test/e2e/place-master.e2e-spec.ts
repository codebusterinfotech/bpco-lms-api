// test/e2e/place-master.e2e-spec.ts
//
// SW30 (user 2026-12-28): every workspace has a `place_master` table for the company's tree of
// places, each with its type. The list comes in with a command, all of it or nothing.
// The places here are made up.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { importPlaces, PlaceRow, PlacesImportResult } from '../../src/database/places-import';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { applyTenantMigrations } from '../../src/database/tenant-migrations';
import { Place } from '../../src/entities/tenant/place.entity';
import { createTestApp } from './helpers';

const place = (id: number, type: PlaceRow['type'], parent_id: number | null, lft: number, rgt: number, more: Partial<PlaceRow> = {}): PlaceRow => ({
  id, type, kind: type, name: `Place ${id}`, name_g: null, wing: 'male', parent_id, lft, rgt, is_pr_mandal: false, reg_no: null, print_order: null, ...more,
});
/** Children before parents on purpose: the order of the file must not matter. */
const LIST: PlaceRow[] = [
  place(50, 'mandal', 40, 5, 6, { kind: 'BSC Mandal', name: 'Test Mandal', name_g: 'ટેસ્ટ મંડળ', is_pr_mandal: true, reg_no: 'T1' }),
  place(51, 'mandal', 40, 7, 8, { kind: 'Shishu Mandal' }),
  place(40, 'xetra', 30, 4, 9, { print_order: 1.5 }),
  place(30, 'zone', 20, 3, 10),
  place(20, 'region', 2, 2, 11),
  place(2, 'department', null, 1, 12),
];

describe('Place master table and its import (SW30)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'placeco';
  const SCHEMA = `tenant_${SUB}`;

  const inSpace = <T>(fn: (m: import('typeorm').EntityManager) => Promise<T>): Promise<T> =>
    ds.transaction(async (m) => {
      await m.query(`SET LOCAL search_path TO "${SCHEMA}", public`);
      return fn(m);
    });
  const load = (rows: PlaceRow[]): Promise<PlacesImportResult> => inSpace((m) => importPlaces(m, rows));
  const count = async () => (await ds.query(`SELECT count(*)::int AS n FROM "${SCHEMA}".place_master`))[0].n as number;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Place Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: 'admin@placeco.test',
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('PLC-01 SW30 a new workspace has an empty place_master table', async () => {
    expect(await count()).toBe(0);
  });

  it('PLC-02 SW30 a list with a fault is refused as a whole, and the message names the place', async () => {
    const swap = (id: number, more: Partial<PlaceRow>) => LIST.map((r) => (r.id === id ? { ...r, ...more } : r));
    await expect(load([])).rejects.toThrow(/no places/);
    await expect(load([...LIST, LIST[0]])).rejects.toThrow(/Place 50: the id is there twice/);
    await expect(load(swap(50, { parent_id: 999 }))).rejects.toThrow(/Place 50: its parent 999 is not in the file/);
    await expect(load(swap(50, { parent_id: 30 }))).rejects.toThrow(/Place 50: a mandal belongs in a xetra, not in a zone/);
    await expect(load(swap(40, { type: 'village' as PlaceRow['type'] }))).rejects.toThrow(/Place 40: unknown type "village"/);
    await expect(load(swap(30, { name: ' ' }))).rejects.toThrow(/Place 30: no name/);
    await expect(load(swap(51, { wing: 'x' as 'male' }))).rejects.toThrow(/Place 51: wing "x"/);
    await expect(load(swap(51, { lft: 20, rgt: 21 }))).rejects.toThrow(/Place 51: lft and rgt are not inside/);
    expect(await count()).toBe(0);
  });

  it('PLC-03 SW30 the list goes in with type, both names, wing, parent and print order', async () => {
    expect(await load(LIST)).toEqual({ added: 6, updated: 0, same: 0, notInFile: 0 });
    const repo = (id: number) => inSpace((m) => m.getRepository(Place).findOneByOrFail({ id }));
    expect(await repo(50)).toMatchObject({
      type: 'mandal', kind: 'BSC Mandal', name: 'Test Mandal', nameG: 'ટેસ્ટ મંડળ', wing: 'male', parentId: 40, lft: 5, rgt: 6, isPrMandal: true, regNo: 'T1', printOrder: null,
    });
    expect(await repo(40)).toMatchObject({ type: 'xetra', parentId: 30, printOrder: '1.5' });
    expect(await repo(2)).toMatchObject({ type: 'department', parentId: null });
  });

  it('PLC-04 SW30 the same list again changes nothing; a changed place is updated; one left out stays', async () => {
    expect(await load(LIST)).toEqual({ added: 0, updated: 0, same: 6, notInFile: 0 });
    const next = LIST.filter((r) => r.id !== 51).map((r) => (r.id === 50 ? { ...r, name: 'New name' } : r));
    expect(await load(next)).toEqual({ added: 0, updated: 1, same: 4, notInFile: 1 });
    expect(await count()).toBe(6);
  });

  it('PLC-05 SW30 the next deploys leave the places alone, and an older workspace gets the table', async () => {
    await applyTenantMigrations(ds, SCHEMA);
    expect(await count()).toBe(6);
    await ds.query(`DROP TABLE "${SCHEMA}".user_places`); // points at the places (SW31); comes back with them
    await ds.query(`DROP TABLE "${SCHEMA}".place_master`);
    await applyTenantMigrations(ds, SCHEMA);
    expect(await count()).toBe(0);
  });

  it('PLC-06 SW30 the database refuses an unknown type or wing, and a parent that is not there', async () => {
    const insert = (id: number, type: string, wing: string, parent: string) =>
      ds.query(`INSERT INTO "${SCHEMA}".place_master (id, type, kind, name, wing, parent_id, lft, rgt) VALUES (${id}, '${type}', 'k', 'n', '${wing}', ${parent}, 1, 2)`);
    await expect(insert(1, 'village', 'male', 'NULL')).rejects.toThrow(/check constraint/);
    await expect(insert(1, 'region', 'other', 'NULL')).rejects.toThrow(/check constraint/);
    await expect(insert(1, 'region', 'male', '77')).rejects.toThrow(/foreign key/);
  });
});
