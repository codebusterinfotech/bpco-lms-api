"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.karyakarEmail = void 0;
exports.karyakarProblems = karyakarProblems;
exports.importKaryakars = importKaryakars;
require("reflect-metadata");
const fs_1 = require("fs");
const email_crypto_1 = require("../common/crypto/email-crypto");
const karyakarEmail = (kno) => `k${kno}@karyakar.invalid`;
exports.karyakarEmail = karyakarEmail;
function karyakarProblems(rows, places, designations) {
    if (!Array.isArray(rows) || !rows.length)
        return ['The file has no people.'];
    const problems = [];
    const numbers = new Set();
    const ids = new Set();
    for (const r of rows) {
        const bad = (what) => problems.push(`Number ${r.kno}: ${what}`);
        if (!Number.isInteger(r.kno) || r.kno < 1)
            bad('the number is not a whole number.');
        if (numbers.has(r.kno))
            bad('the number is there twice.');
        numbers.add(r.kno);
        if (!Number.isInteger(r.company_id) || ids.has(r.company_id))
            bad('the company id is missing or there twice.');
        ids.add(r.company_id);
        if (!r.name?.trim() || r.name.length > 255)
            bad('no name, or a name that is too long.');
        if (r.gender !== 'male' && r.gender !== 'female')
            bad(`gender "${String(r.gender)}" is not male or female.`);
        if (r.mobile !== null && !/^\d{6,15}$/.test(r.mobile))
            bad('the mobile number is not right.');
        if (!r.posts?.length)
            bad('no place and designation.');
        const seen = new Set();
        for (const [place, designation] of r.posts ?? []) {
            if (!places.has(place))
                bad(`place ${place} is not in the place master.`);
            if (!designations.has(designation))
                bad(`designation ${designation} is not in the list.`);
            if (seen.has(`${place}/${designation}`))
                bad(`place ${place} with designation ${designation} is there twice.`);
            seen.add(`${place}/${designation}`);
        }
    }
    return problems;
}
async function importKaryakars(m, tenantId, rows) {
    const idsOf = async (table) => new Set((await m.query(`SELECT id FROM ${table}`)).map((r) => r.id));
    const problems = karyakarProblems(rows, await idsOf('place_master'), await idsOf('designations'));
    const twice = await m.query(`SELECT btrim(employee_id) AS n FROM users WHERE deleted_at IS NULL AND btrim(employee_id) = ANY($1) GROUP BY 1 HAVING count(*) > 1`, [rows.map((r) => String(r.kno))]);
    for (const t of twice)
        problems.push(`Number ${t.n}: two people in the LMS have this Employee ID.`);
    if (problems.length) {
        const more = problems.length > 20 ? `\n... and ${problems.length - 20} more` : '';
        throw new Error(`The list has ${problems.length} fault(s), nothing was saved:\n${problems.slice(0, 20).join('\n')}${more}`);
    }
    const [admin] = await m.query(`SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id
      WHERE r.role = 'tenant_admin' AND u.status = 'active' AND u.deleted_at IS NULL
      ORDER BY u.created_at, u.id LIMIT 1`);
    if (!admin)
        throw new Error('This workspace has no active admin; people are added in the name of one.');
    const data = rows.map((r) => {
        const email = (0, exports.karyakarEmail)(r.kno);
        return { ...r, kno: String(r.kno), email_hash: (0, email_crypto_1.emailHash)(email), email_enc: (0, email_crypto_1.encryptEmail)(email) };
    });
    await m.query(`CREATE TEMP TABLE karyakar_in ON COMMIT DROP AS
     SELECT r.*, NULL::uuid AS user_id, false AS is_new,
            (SELECT d.name FROM jsonb_array_elements(r.posts) p JOIN designations d ON d.id = (p->>1)::int
              ORDER BY d.hierarchy, d.id LIMIT 1) AS designation
       FROM jsonb_to_recordset($1::jsonb) AS r(
         kno text, company_id int, name text, name_g text, gender text, mobile text, posts jsonb, email_hash text, email_enc text)`, [JSON.stringify(data)]);
    await m.query(`UPDATE karyakar_in k SET user_id = u.id FROM users u WHERE u.deleted_at IS NULL AND btrim(u.employee_id) = k.kno`);
    await m.query(`UPDATE karyakar_in SET user_id = uuid_generate_v4(), is_new = true WHERE user_id IS NULL`);
    await m.query(`INSERT INTO public.identities (email_hash, email_enc, email_unproven)
     SELECT email_hash, email_enc, true FROM karyakar_in WHERE is_new ON CONFLICT (email_hash) DO NOTHING`);
    await m.query(`INSERT INTO users (id, email_hash, email_enc, identity_id, name, status, employee_id, invited_by)
     SELECT k.user_id, k.email_hash, k.email_enc, i.id, k.name, 'active', k.kno, $1::uuid
       FROM karyakar_in k JOIN public.identities i ON i.email_hash = k.email_hash WHERE k.is_new`, [admin.id]);
    await m.query(`INSERT INTO user_roles (user_id, role, assigned_by) SELECT user_id, 'learner', $1::uuid FROM karyakar_in WHERE is_new`, [admin.id]);
    await m.query(`INSERT INTO public.user_directory (email_hash, email_enc, identity_id, tenant_id, tenant_user_id, status)
     SELECT k.email_hash, k.email_enc, i.id, $1::uuid, k.user_id, 'active'
       FROM karyakar_in k JOIN public.identities i ON i.email_hash = k.email_hash WHERE k.is_new`, [tenantId]);
    const changed = await m.query(`WITH done AS (
       UPDATE users u SET name = k.name, name_g = k.name_g, gender = k.gender, mobile = k.mobile,
              designation = k.designation, company_person_id = k.company_id, updated_at = now()
         FROM karyakar_in k
        WHERE u.id = k.user_id
          AND (u.name, u.name_g, u.gender, u.mobile, u.designation, u.company_person_id)
              IS DISTINCT FROM (k.name::varchar, k.name_g::varchar, k.gender::varchar, k.mobile::varchar, k.designation, k.company_id)
       RETURNING k.is_new)
     SELECT is_new FROM done`);
    await m.query(`DELETE FROM user_places up USING karyakar_in k
      WHERE up.user_id = k.user_id AND NOT k.posts @> jsonb_build_array(jsonb_build_array(up.place_id, up.designation_id))`);
    await m.query(`INSERT INTO user_places (user_id, place_id, designation_id)
     SELECT k.user_id, (p->>0)::int, (p->>1)::int FROM karyakar_in k, jsonb_array_elements(k.posts) p
     ON CONFLICT DO NOTHING`);
    const added = data.length ? (await m.query(`SELECT count(*)::int AS n FROM karyakar_in WHERE is_new`))[0].n : 0;
    await m.query(`INSERT INTO audit_logs (action, category, entity_type, entity_label, details, actor_role)
     VALUES ('user.karyakars_imported', 'user', 'user', 'Company list', $1::jsonb, 'system')`, [JSON.stringify({ people: rows.length, added })]);
    return { added, updated: changed.filter((c) => !c.is_new).length, posts: rows.reduce((n, r) => n + r.posts.length, 0) };
}
async function run() {
    const [file, name] = process.argv.slice(2);
    const { default: dataSource } = await Promise.resolve().then(() => __importStar(require('./data-source')));
    const subdomain = (name || process.env.SINGLE_WORKSPACE || '').trim().toLowerCase();
    if (!file)
        throw new Error('Give the file with the people.');
    if (!subdomain)
        throw new Error('Name the workspace: set SINGLE_WORKSPACE or give it as the second argument.');
    const rows = JSON.parse((0, fs_1.readFileSync)(file, 'utf8'));
    await dataSource.initialize();
    try {
        const [tenant] = await dataSource.query(`SELECT id, schema_name, max_users FROM public.tenants WHERE subdomain = $1 AND deleted_at IS NULL`, [subdomain]);
        if (!tenant)
            throw new Error(`No workspace named "${subdomain}".`);
        if (tenant.max_users)
            throw new Error('This workspace has a limit on its people; the import is made for one without.');
        const r = await dataSource.transaction(async (m) => {
            await m.query(`SELECT set_config('search_path', $1, true)`, [`"${tenant.schema_name}", public`]);
            return importKaryakars(m, tenant.id, rows);
        });
        console.log(`People in "${subdomain}": ${rows.length} in the file, ${r.added} added, ${r.updated} updated, ${r.posts} places with a designation.`);
    }
    finally {
        await dataSource.destroy();
    }
}
if (require.main === module) {
    run().catch((err) => {
        console.error(`karyakars-import failed: ${err.message ?? err}`);
        process.exit(1);
    });
}
//# sourceMappingURL=karyakars-import.js.map