// src/database/designations-seed.ts
//
// SW20 (user 2026-12-26): the company's own list of designations, as the user gave it
// (id, name, GShortcode, DGName, Hierarchy). The ids are the company's ids, not made here, so
// both systems name a designation by the same number; that is why the list has gaps.
//
// The list goes into a workspace's `designations` table once, when that table is empty
// (tenant-migrations.ts, 'sw20-designations'). Changing this file later does not change a
// table that already has rows.

export interface DesignationSeed {
  id: number;
  name: string;
  /** Short code; one row of the list came without one. */
  gShortcode: string | null;
  dgName: string;
  hierarchy: number;
}

export const BPCO_DESIGNATIONS: readonly DesignationSeed[] = [
  { id: 2, name: 'Department Admin', gShortcode: null, dgName: 'Aheval Admin', hierarchy: 2.2 },
  { id: 3, name: 'Sah-Aayojak', gShortcode: 'એસ.એ.', dgName: 'સહઆયોજક', hierarchy: 5 },
  { id: 4, name: 'Vyavasthapak', gShortcode: 'વી.એસ.', dgName: 'વ્યવસ્થાપક', hierarchy: 6 },
  { id: 5, name: 'Sanyojak', gShortcode: 'એસ.વાય.', dgName: 'સંયોજક', hierarchy: 7 },
  { id: 6, name: 'Nirdeshak', gShortcode: 'એન.ડી.', dgName: 'નિર્દેશક', hierarchy: 8 },
  { id: 7, name: 'Sahnirdeshak', gShortcode: 'એસ.એન.ડી.', dgName: 'સહનિર્દેશક', hierarchy: 9 },
  { id: 8, name: 'Bal Nirikshak', gShortcode: 'બી.એન.કે.', dgName: 'બાળ નિરીક્ષક', hierarchy: 10 },
  { id: 9, name: 'BSC Sanchalak', gShortcode: 'બી.એસ.', dgName: 'બી.એસ.સી. સંચાલક', hierarchy: 11 },
  { id: 10, name: 'BSS Sanchalak', gShortcode: 'બી.એસ.એસ.', dgName: 'બી.એસ.એસ. સંચાલક', hierarchy: 13 },
  { id: 11, name: 'Shishu Sanchalak', gShortcode: 'એસ.એસ.', dgName: 'શિશુ સંચાલક', hierarchy: 12 },
  { id: 12, name: 'Regional Sahayak Sant', gShortcode: 'આર.એસ.', dgName: 'રિઝનલ સહાયક સંત', hierarchy: 2.1 },
  { id: 13, name: 'Bal Pravutti Sant', gShortcode: 'બી.પી.એસ.', dgName: 'બાળપ્રવૃત્તિ સંત', hierarchy: 3 },
  { id: 14, name: 'Pujya Sant', gShortcode: 'પી.એસ.', dgName: 'પૂજ્ય સંત', hierarchy: 1.2 },
  { id: 15, name: 'BSC Sahsanchalak', gShortcode: 'એસ.બી.એસ.', dgName: 'બી.એસ.સી. સહસંચાલક', hierarchy: 22 },
  { id: 17, name: 'Xetriya Karyalay Sanchalak', gShortcode: 'એક્સ.કે.એસ.', dgName: 'ક્ષેત્રિય કાર્યાલય સંચાલક', hierarchy: 14 },
  { id: 18, name: 'Xetriya Bal-Balika Sanyojak', gShortcode: 'એક્સ.બી.બી.એલ.એસ.', dgName: 'ક્ષેત્રિય બાળ-બાલિકા સંયોજક', hierarchy: 19 },
  { id: 19, name: 'BSS Sahsanchalak', gShortcode: 'એસ.બી.એસ.એસ.', dgName: 'બી.એસ.એસ. સહસંચાલક', hierarchy: 24 },
  { id: 24, name: 'Shishu Sahsanchalak', gShortcode: 'એસ.એસ.એસ.', dgName: 'શિશુ સહસંચાલક', hierarchy: 23 },
  { id: 25, name: 'Ayojak', gShortcode: 'એ.વાય.', dgName: 'આયોજક', hierarchy: 4 },
  { id: 27, name: 'Vidyamandir Sanchalak', gShortcode: 'વી.એમ.', dgName: 'વિદ્યામંદિર સંચાલક', hierarchy: 17 },
  { id: 28, name: 'Bal Prakash Nirixak', gShortcode: 'બી.પી.એન.', dgName: 'બાળ પ્રકાશ નિરીક્ષક', hierarchy: 15 },
  { id: 29, name: 'Bal Parixa Nirixak', gShortcode: 'બી.પી.એક્સ.એન.', dgName: 'બાળ પરીક્ષા નિરીક્ષક', hierarchy: 16 },
  { id: 30, name: 'Sakriya Karaykar', gShortcode: 'એસ.કે.', dgName: 'સક્રિય કાર્યકર', hierarchy: 20 },
  { id: 31, name: 'Zonal trainer', gShortcode: 'ઝો.ટ્રે.', dgName: 'ઝોનલ ટ્રેનર', hierarchy: 18 },
  { id: 32, name: 'Country Coordinator', gShortcode: 'CC', dgName: 'Country Coordinator', hierarchy: 2.3 },
  { id: 33, name: 'SahSanyojak', gShortcode: 'એસ.એસ.વાય.', dgName: 'સહસંયોજક', hierarchy: 7.1 },
  { id: 34, name: 'Coordinator Balika', gShortcode: 'GBZ', dgName: 'Coordinator Balika', hierarchy: 3.1 },
];

/** A text value as a SQL literal: a quote inside it is doubled, a missing value is NULL. */
const sqlText = (value: string | null): string => (value === null ? 'NULL' : `'${value.replace(/'/g, "''")}'`);

/**
 * The rows as the body of a SQL `VALUES` list: (id, name, g_shortcode, dg_name, hierarchy).
 * The numbers are checked, so nothing but a number can reach the SQL text.
 */
export function designationValuesSql(rows: readonly DesignationSeed[]): string {
  if (rows.length === 0) throw new Error('The designations list is empty.');
  return rows
    .map((row) => {
      if (!Number.isInteger(row.id)) throw new Error(`Designation id must be a whole number: ${row.id}`);
      if (!Number.isFinite(row.hierarchy)) throw new Error(`Designation ${row.id}: hierarchy must be a number.`);
      return `(${row.id}, ${sqlText(row.name)}, ${sqlText(row.gShortcode)}, ${sqlText(row.dgName)}, ${row.hierarchy})`;
    })
    .join(',\n');
}
