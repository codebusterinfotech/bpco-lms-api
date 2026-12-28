// test/e2e/designations.e2e-spec.ts
//
// SW20 (user 2026-12-26): every workspace has a `designations` table that holds the company's own
// list of designations (id, name, GShortcode, DGName, Hierarchy), with the company's own ids. The
// list is put in once, when the table is empty. All workspace migrations run again on every deploy,
// so a later deploy must not double the rows, and must not bring back a row that was changed or
// taken out.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { applyTenantMigrations } from '../../src/database/tenant-migrations';
import { Designation } from '../../src/entities/tenant/designation.entity';
import { createTestApp } from './helpers';

describe('Designations table with the company list (SW20)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'desigco';
  const SCHEMA = `tenant_${SUB}`;

  /** The ids of the list the user gave on 2026-12-26, in the order of their Hierarchy number. */
  const IDS_BY_HIERARCHY = [
    14, 12, 2, 32, 13, 34, 25, 3, 4, 5, 33, 6, 7, 8, 9, 11, 10, 17, 28, 29, 27, 31, 18, 30, 15, 24, 19,
  ];

  const rows = (): Promise<Array<{ id: number; name: string; g_shortcode: string | null; dg_name: string; hierarchy: string }>> =>
    // d.hierarchy: the column (a number), not the text of the same name in the answer.
    ds.query(`SELECT d.id, d.name, d.g_shortcode, d.dg_name, d.hierarchy::text AS hierarchy FROM "${SCHEMA}".designations d ORDER BY d.hierarchy`);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Designation Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: 'admin@desigco.test',
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('DSG-01 SW20 a new workspace has the designations table with the 27 rows of the list, sorted right by hierarchy', async () => {
    const all = await rows();
    expect(all).toHaveLength(27);
    // Hierarchy is a number (2.1 before 2.2 before 3, and 10 after 9), not text.
    expect(all.map((r) => r.id)).toEqual(IDS_BY_HIERARCHY);
  });

  it('DSG-02 SW20 the rows are stored as given: id, both names, short code and hierarchy', async () => {
    const byId = new Map((await rows()).map((r) => [r.id, r]));
    // No short code in the list (NULL), an English second name, a hierarchy with a decimal.
    expect(byId.get(2)).toEqual({ id: 2, name: 'Department Admin', g_shortcode: null, dg_name: 'Aheval Admin', hierarchy: '2.2' });
    // Gujarati short code and name.
    expect(byId.get(3)).toEqual({ id: 3, name: 'Sah-Aayojak', g_shortcode: 'એસ.એ.', dg_name: 'સહઆયોજક', hierarchy: '5' });
    expect(byId.get(14)).toEqual({ id: 14, name: 'Pujya Sant', g_shortcode: 'પી.એસ.', dg_name: 'પૂજ્ય સંત', hierarchy: '1.2' });
    expect(byId.get(18)).toEqual({
      id: 18, name: 'Xetriya Bal-Balika Sanyojak', g_shortcode: 'એક્સ.બી.બી.એલ.એસ.', dg_name: 'ક્ષેત્રિય બાળ-બાલિકા સંયોજક', hierarchy: '19',
    });
    expect(byId.get(33)).toEqual({ id: 33, name: 'SahSanyojak', g_shortcode: 'એસ.એસ.વાય.', dg_name: 'સહસંયોજક', hierarchy: '7.1' });
    expect(byId.get(34)).toEqual({ id: 34, name: 'Coordinator Balika', g_shortcode: 'GBZ', dg_name: 'Coordinator Balika', hierarchy: '3.1' });
    // The ids are the company's own: the gaps of the list stay gaps.
    for (const missing of [1, 16, 20, 21, 22, 23, 26, 35]) expect(byId.has(missing)).toBe(false);
  });

  it('DSG-03 SW20 the code reads the table through its entity', async () => {
    const found = await ds.transaction(async (m) => {
      await m.query(`SET LOCAL search_path TO "${SCHEMA}", public`);
      return m.getRepository(Designation).findOneByOrFail({ id: 12 });
    });
    expect(found).toMatchObject({ id: 12, name: 'Regional Sahayak Sant', gShortcode: 'આર.એસ.', dgName: 'રિઝનલ સહાયક સંત', hierarchy: '2.1' });
    expect(found.createdAt).toBeInstanceOf(Date);
    expect(found.updatedAt).toBeInstanceOf(Date);
  });

  it('DSG-04 SW20 the next deploys neither double the rows nor bring back a changed or removed one', async () => {
    await ds.query(`UPDATE "${SCHEMA}".designations SET name = 'Changed here' WHERE id = 25`);
    await ds.query(`DELETE FROM "${SCHEMA}".designations WHERE id = 31`);

    await expect(applyTenantMigrations(ds, SCHEMA)).resolves.toBeUndefined();
    await expect(applyTenantMigrations(ds, SCHEMA)).resolves.toBeUndefined(); // and again, as the next deploy would

    const all = await rows();
    expect(all).toHaveLength(26);
    expect(all.find((r) => r.id === 25)?.name).toBe('Changed here');
    expect(all.some((r) => r.id === 31)).toBe(false);
  });

  it('DSG-05 SW20 a workspace made before this change gets the table and the list on its next migration', async () => {
    // As an older workspace: no such table yet, and so no table that points at it either (SW24).
    await ds.query(`DROP TABLE IF EXISTS "${SCHEMA}".course_designations`);
    await ds.query(`DROP TABLE IF EXISTS "${SCHEMA}".user_places`); // SW31
    await ds.query(`DROP TABLE "${SCHEMA}".designations`);
    await applyTenantMigrations(ds, SCHEMA);
    expect((await rows()).map((r) => r.id)).toEqual(IDS_BY_HIERARCHY);
    // The table that points at the list comes back with it.
    const [link] = await ds.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'course_designations'`, [SCHEMA]);
    expect(link.n).toBe(1);
  });

  it('DSG-06 SW20 an id can be used once only, and a row needs both names and a hierarchy', async () => {
    const insert = (cols: string, values: string) => ds.query(`INSERT INTO "${SCHEMA}".designations (${cols}) VALUES (${values})`);
    await expect(insert('id, name, dg_name, hierarchy', `14, 'Again', 'Again', 1`)).rejects.toThrow(/designations_pkey/);
    await expect(insert('id, dg_name, hierarchy', `900, 'No name', 1`)).rejects.toThrow(/null value in column "name"/);
    await expect(insert('id, name, hierarchy', `901, 'No second name', 1`)).rejects.toThrow(/null value in column "dg_name"/);
    await expect(insert('id, name, dg_name', `902, 'No hierarchy', 'No hierarchy'`)).rejects.toThrow(/null value in column "hierarchy"/);
    await expect(insert('name, dg_name, hierarchy', `'No id', 'No id', 1`)).rejects.toThrow(/null value in column "id"/);
  });
});
