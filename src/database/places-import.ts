// src/database/places-import.ts
//
// SW30 (client copy): puts the company's list of places into the workspace table `place_master`.
//
//   npm run places:import -- <file.json> [workspace]        # ts-node (local)
//   npm run places:import:prod -- <file.json> [workspace]   # node dist/... (on the server, in the release folder)
//
// The file is a JSON list of rows (PlaceRow). It is the company's data: keep it out of this repo.
// The whole list is checked first and saved in one go, or nothing is saved. Safe to run again: a
// place that is there already is updated, and a place that is not in the file is left as it is.
import 'reflect-metadata';
import { readFileSync } from 'fs';
import { EntityManager } from 'typeorm';
import { PLACE_TYPES, PlaceType } from '../entities/tenant/place.entity';

export interface PlaceRow {
  id: number;
  type: PlaceType;
  kind: string;
  name: string;
  name_g: string | null;
  wing: 'male' | 'female';
  parent_id: number | null;
  lft: number;
  rgt: number;
  is_pr_mandal: boolean;
  reg_no: string | null;
  print_order: number | null;
}

export interface PlacesImportResult {
  added: number;
  updated: number;
  same: number;
  /** In the table but not in the file. Left as they are. */
  notInFile: number;
}

/** What is wrong with the list, one line for each fault; empty when it is good. */
export function placeProblems(rows: PlaceRow[]): string[] {
  if (!Array.isArray(rows) || !rows.length) return ['The file has no places.'];
  const problems: string[] = [];
  const byId = new Map<number, PlaceRow>();
  for (const r of rows) {
    if (byId.has(r.id)) problems.push(`Place ${r.id}: the id is there twice.`);
    byId.set(r.id, r);
  }
  for (const r of rows) {
    const bad = (what: string) => problems.push(`Place ${r.id}: ${what}`);
    if (!Number.isInteger(r.id) || r.id < 1) bad('the id is not a whole number.');
    if (!r.name?.trim()) bad('no name.');
    if (!r.kind?.trim()) bad('no kind.');
    if (r.wing !== 'male' && r.wing !== 'female') bad(`wing "${String(r.wing)}" is not male or female.`);
    const level = PLACE_TYPES.indexOf(r.type);
    if (level < 0) {
      bad(`unknown type "${String(r.type)}".`);
      continue;
    }
    if (!Number.isInteger(r.lft) || !Number.isInteger(r.rgt) || r.lft >= r.rgt) bad('lft and rgt are not right.');
    if (level === 0) {
      if (r.parent_id !== null) bad('a department has no parent.');
      continue;
    }
    const parent = r.parent_id === null ? undefined : byId.get(r.parent_id);
    if (!parent) bad(`its parent ${String(r.parent_id)} is not in the file.`);
    else if (parent.type !== PLACE_TYPES[level - 1]) bad(`a ${r.type} belongs in a ${PLACE_TYPES[level - 1]}, not in a ${parent.type}.`);
    else if (!(parent.lft < r.lft && r.rgt < parent.rgt)) bad('lft and rgt are not inside those of its parent.');
  }
  return problems;
}

const FIELDS = ['type', 'kind', 'name', 'name_g', 'wing', 'parent_id', 'lft', 'rgt', 'is_pr_mandal', 'reg_no', 'print_order'];

/** Saves the list. Runs in the caller's transaction, whose search_path is the workspace. */
export async function importPlaces(m: EntityManager, rows: PlaceRow[]): Promise<PlacesImportResult> {
  const problems = placeProblems(rows);
  if (problems.length) {
    const more = problems.length > 20 ? `\n... and ${problems.length - 20} more` : '';
    throw new Error(`The list has ${problems.length} fault(s), nothing was saved:\n${problems.slice(0, 20).join('\n')}${more}`);
  }
  const values = FIELDS.map((f) => `EXCLUDED.${f}`).join(', ');
  // The parent key is checked at the end of the statement, so the order of the rows does not matter.
  const saved: Array<{ added: boolean }> = await m.query(
    `INSERT INTO place_master AS p (id, ${FIELDS.join(', ')})
     SELECT id, ${FIELDS.join(', ')} FROM jsonb_to_recordset($1::jsonb) AS r(
       id int, type text, kind text, name text, name_g text, wing text, parent_id int,
       lft int, rgt int, is_pr_mandal boolean, reg_no text, print_order numeric)
     ON CONFLICT (id) DO UPDATE SET (${FIELDS.join(', ')}, updated_at) = ROW(${values}, now())
       WHERE (${FIELDS.map((f) => `p.${f}`).join(', ')}) IS DISTINCT FROM (${values})
     RETURNING (xmax = 0) AS added`,
    [JSON.stringify(rows)],
  );
  const added = saved.filter((s) => s.added).length;
  const [{ n }]: Array<{ n: number }> = await m.query(`SELECT count(*)::int AS n FROM place_master`);
  return { added, updated: saved.length - added, same: rows.length - saved.length, notInFile: n - rows.length };
}

async function run(): Promise<void> {
  const [file, name] = process.argv.slice(2);
  const { default: dataSource } = await import('./data-source');
  const subdomain = (name || process.env.SINGLE_WORKSPACE || '').trim().toLowerCase();
  if (!file) throw new Error('Give the file with the places.');
  if (!subdomain) throw new Error('Name the workspace: set SINGLE_WORKSPACE or give it as the second argument.');
  const rows = JSON.parse(readFileSync(file, 'utf8')) as PlaceRow[];
  await dataSource.initialize();
  try {
    const [tenant]: Array<{ schema_name: string }> = await dataSource.query(
      `SELECT schema_name FROM public.tenants WHERE subdomain = $1 AND deleted_at IS NULL`,
      [subdomain],
    );
    if (!tenant) throw new Error(`No workspace named "${subdomain}".`);
    const r = await dataSource.transaction(async (m) => {
      await m.query(`SELECT set_config('search_path', $1, true)`, [`"${tenant.schema_name}", public`]);
      return importPlaces(m, rows);
    });
    console.log(`Places in "${subdomain}": ${r.added} added, ${r.updated} updated, ${r.same} unchanged, ${r.notInFile} in the table but not in the file.`);
  } finally {
    await dataSource.destroy();
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error(`places-import failed: ${(err as Error).message ?? err}`);
    process.exit(1);
  });
}
