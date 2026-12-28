// src/database/karyakars-import.ts
//
// SW31 (client copy): puts the company's people (karyakars) into the workspace as learners, each
// with their gender and with every place and designation they have.
//
//   npm run karyakars:import -- <file.json> [workspace]        # ts-node (local)
//   npm run karyakars:import:prod -- <file.json> [workspace]   # node dist/... (on the server, in the release folder)
//
// The file is a JSON list of rows (KaryakarRow). It holds personal data: never put it in a repo.
// Import the places first (places-import.ts). The whole list is checked first and saved in one go,
// or nothing is saved. Safe to run again: a person is found by their number (Employee ID) and
// updated; their email, status and roles stay as they are, and people not in the file are left alone.
import 'reflect-metadata';
import { readFileSync } from 'fs';
import { EntityManager } from 'typeorm';
import { emailHash, encryptEmail } from '../common/crypto/email-crypto';

export interface KaryakarRow {
  /** The person's number (Kno). It is their Employee ID here, and the number SSO sends. */
  kno: number;
  /** The company's inner id of the person (ID in their tables). Kept so both systems can be matched. */
  company_id: number;
  name: string;
  name_g: string | null;
  gender: 'male' | 'female';
  mobile: string | null;
  /** Every place and designation of the person: [place id, designation id]. */
  posts: Array<[number, number]>;
}

export interface KaryakarsImportResult {
  added: number;
  updated: number;
  posts: number;
}

/**
 * The company's list has no email addresses and the LMS needs one for each person, so each gets one
 * made from their number. ".invalid" can never exist, and MailService sends nothing to it.
 */
export const karyakarEmail = (kno: number): string => `k${kno}@karyakar.invalid`;

/** What is wrong with the list, one line for each fault; empty when it is good. Names no person, only numbers. */
export function karyakarProblems(rows: KaryakarRow[], places: Set<number>, designations: Set<number>): string[] {
  if (!Array.isArray(rows) || !rows.length) return ['The file has no people.'];
  const problems: string[] = [];
  const numbers = new Set<number>();
  const ids = new Set<number>();
  for (const r of rows) {
    const bad = (what: string) => problems.push(`Number ${r.kno}: ${what}`);
    if (!Number.isInteger(r.kno) || r.kno < 1) bad('the number is not a whole number.');
    if (numbers.has(r.kno)) bad('the number is there twice.');
    numbers.add(r.kno);
    if (!Number.isInteger(r.company_id) || ids.has(r.company_id)) bad('the company id is missing or there twice.');
    ids.add(r.company_id);
    if (!r.name?.trim() || r.name.length > 255) bad('no name, or a name that is too long.');
    if (r.gender !== 'male' && r.gender !== 'female') bad(`gender "${String(r.gender)}" is not male or female.`);
    if (r.mobile !== null && !/^\d{6,15}$/.test(r.mobile)) bad('the mobile number is not right.');
    if (!r.posts?.length) bad('no place and designation.');
    const seen = new Set<string>();
    for (const [place, designation] of r.posts ?? []) {
      if (!places.has(place)) bad(`place ${place} is not in the place master.`);
      if (!designations.has(designation)) bad(`designation ${designation} is not in the list.`);
      if (seen.has(`${place}/${designation}`)) bad(`place ${place} with designation ${designation} is there twice.`);
      seen.add(`${place}/${designation}`);
    }
  }
  return problems;
}

/** Saves the list. Runs in the caller's transaction, whose search_path is the workspace. */
export async function importKaryakars(m: EntityManager, tenantId: string, rows: KaryakarRow[]): Promise<KaryakarsImportResult> {
  const idsOf = async (table: string) =>
    new Set(((await m.query(`SELECT id FROM ${table}`)) as Array<{ id: number }>).map((r) => r.id));
  const problems = karyakarProblems(rows, await idsOf('place_master'), await idsOf('designations'));
  const twice: Array<{ n: string }> = await m.query(
    `SELECT btrim(employee_id) AS n FROM users WHERE deleted_at IS NULL AND btrim(employee_id) = ANY($1) GROUP BY 1 HAVING count(*) > 1`,
    [rows.map((r) => String(r.kno))],
  );
  for (const t of twice) problems.push(`Number ${t.n}: two people in the LMS have this Employee ID.`);
  if (problems.length) {
    const more = problems.length > 20 ? `\n... and ${problems.length - 20} more` : '';
    throw new Error(`The list has ${problems.length} fault(s), nothing was saved:\n${problems.slice(0, 20).join('\n')}${more}`);
  }

  // "Added by": the workspace's first admin who is still active.
  const [admin]: Array<{ id: string }> = await m.query(
    `SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id
      WHERE r.role = 'tenant_admin' AND u.status = 'active' AND u.deleted_at IS NULL
      ORDER BY u.created_at, u.id LIMIT 1`,
  );
  if (!admin) throw new Error('This workspace has no active admin; people are added in the name of one.');

  const data = rows.map((r) => {
    const email = karyakarEmail(r.kno);
    return { ...r, kno: String(r.kno), email_hash: emailHash(email), email_enc: encryptEmail(email) };
  });
  // One temporary table for the steps below; it goes with the transaction.
  await m.query(
    `CREATE TEMP TABLE karyakar_in ON COMMIT DROP AS
     SELECT r.*, NULL::uuid AS user_id, false AS is_new,
            (SELECT d.name FROM jsonb_array_elements(r.posts) p JOIN designations d ON d.id = (p->>1)::int
              ORDER BY d.hierarchy, d.id LIMIT 1) AS designation
       FROM jsonb_to_recordset($1::jsonb) AS r(
         kno text, company_id int, name text, name_g text, gender text, mobile text, posts jsonb, email_hash text, email_enc text)`,
    [JSON.stringify(data)],
  );
  await m.query(
    `UPDATE karyakar_in k SET user_id = u.id FROM users u WHERE u.deleted_at IS NULL AND btrim(u.employee_id) = k.kno`,
  );
  await m.query(`UPDATE karyakar_in SET user_id = uuid_generate_v4(), is_new = true WHERE user_id IS NULL`);

  // New people: the login, the member, the learner role and the directory row, as "add person" makes them.
  await m.query(
    `INSERT INTO public.identities (email_hash, email_enc, email_unproven)
     SELECT email_hash, email_enc, true FROM karyakar_in WHERE is_new ON CONFLICT (email_hash) DO NOTHING`,
  );
  await m.query(
    `INSERT INTO users (id, email_hash, email_enc, identity_id, name, status, employee_id, invited_by)
     SELECT k.user_id, k.email_hash, k.email_enc, i.id, k.name, 'active', k.kno, $1::uuid
       FROM karyakar_in k JOIN public.identities i ON i.email_hash = k.email_hash WHERE k.is_new`,
    [admin.id],
  );
  await m.query(
    `INSERT INTO user_roles (user_id, role, assigned_by) SELECT user_id, 'learner', $1::uuid FROM karyakar_in WHERE is_new`,
    [admin.id],
  );
  await m.query(
    `INSERT INTO public.user_directory (email_hash, email_enc, identity_id, tenant_id, tenant_user_id, status)
     SELECT k.email_hash, k.email_enc, i.id, $1::uuid, k.user_id, 'active'
       FROM karyakar_in k JOIN public.identities i ON i.email_hash = k.email_hash WHERE k.is_new`,
    [tenantId],
  );

  // Everybody in the file: the company's list is right about these fields.
  const changed: Array<{ is_new: boolean }> = await m.query(
    `WITH done AS (
       UPDATE users u SET name = k.name, name_g = k.name_g, gender = k.gender, mobile = k.mobile,
              designation = k.designation, company_person_id = k.company_id, updated_at = now()
         FROM karyakar_in k
        WHERE u.id = k.user_id
          AND (u.name, u.name_g, u.gender, u.mobile, u.designation, u.company_person_id)
              IS DISTINCT FROM (k.name::varchar, k.name_g::varchar, k.gender::varchar, k.mobile::varchar, k.designation, k.company_id)
       RETURNING k.is_new)
     SELECT is_new FROM done`,
  );
  await m.query(
    `DELETE FROM user_places up USING karyakar_in k
      WHERE up.user_id = k.user_id AND NOT k.posts @> jsonb_build_array(jsonb_build_array(up.place_id, up.designation_id))`,
  );
  await m.query(
    `INSERT INTO user_places (user_id, place_id, designation_id)
     SELECT k.user_id, (p->>0)::int, (p->>1)::int FROM karyakar_in k, jsonb_array_elements(k.posts) p
     ON CONFLICT DO NOTHING`,
  );
  const added = data.length ? ((await m.query(`SELECT count(*)::int AS n FROM karyakar_in WHERE is_new`)) as Array<{ n: number }>)[0].n : 0;
  await m.query(
    `INSERT INTO audit_logs (action, category, entity_type, entity_label, details, actor_role)
     VALUES ('user.karyakars_imported', 'user', 'user', 'Company list', $1::jsonb, 'system')`,
    [JSON.stringify({ people: rows.length, added })],
  );
  return { added, updated: changed.filter((c) => !c.is_new).length, posts: rows.reduce((n, r) => n + r.posts.length, 0) };
}

async function run(): Promise<void> {
  const [file, name] = process.argv.slice(2);
  const { default: dataSource } = await import('./data-source');
  const subdomain = (name || process.env.SINGLE_WORKSPACE || '').trim().toLowerCase();
  if (!file) throw new Error('Give the file with the people.');
  if (!subdomain) throw new Error('Name the workspace: set SINGLE_WORKSPACE or give it as the second argument.');
  const rows = JSON.parse(readFileSync(file, 'utf8')) as KaryakarRow[];
  await dataSource.initialize();
  try {
    const [tenant]: Array<{ id: string; schema_name: string; max_users: number | null }> = await dataSource.query(
      `SELECT id, schema_name, max_users FROM public.tenants WHERE subdomain = $1 AND deleted_at IS NULL`,
      [subdomain],
    );
    if (!tenant) throw new Error(`No workspace named "${subdomain}".`);
    if (tenant.max_users) throw new Error('This workspace has a limit on its people; the import is made for one without.');
    const r = await dataSource.transaction(async (m) => {
      await m.query(`SELECT set_config('search_path', $1, true)`, [`"${tenant.schema_name}", public`]);
      return importKaryakars(m, tenant.id, rows);
    });
    console.log(`People in "${subdomain}": ${rows.length} in the file, ${r.added} added, ${r.updated} updated, ${r.posts} places with a designation.`);
  } finally {
    await dataSource.destroy();
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error(`karyakars-import failed: ${(err as Error).message ?? err}`);
    process.exit(1);
  });
}
