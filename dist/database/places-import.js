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
exports.placeProblems = placeProblems;
exports.importPlaces = importPlaces;
require("reflect-metadata");
const fs_1 = require("fs");
const place_entity_1 = require("../entities/tenant/place.entity");
function placeProblems(rows) {
    if (!Array.isArray(rows) || !rows.length)
        return ['The file has no places.'];
    const problems = [];
    const byId = new Map();
    for (const r of rows) {
        if (byId.has(r.id))
            problems.push(`Place ${r.id}: the id is there twice.`);
        byId.set(r.id, r);
    }
    for (const r of rows) {
        const bad = (what) => problems.push(`Place ${r.id}: ${what}`);
        if (!Number.isInteger(r.id) || r.id < 1)
            bad('the id is not a whole number.');
        if (!r.name?.trim())
            bad('no name.');
        if (!r.kind?.trim())
            bad('no kind.');
        if (r.wing !== 'male' && r.wing !== 'female')
            bad(`wing "${String(r.wing)}" is not male or female.`);
        const level = place_entity_1.PLACE_TYPES.indexOf(r.type);
        if (level < 0) {
            bad(`unknown type "${String(r.type)}".`);
            continue;
        }
        if (!Number.isInteger(r.lft) || !Number.isInteger(r.rgt) || r.lft >= r.rgt)
            bad('lft and rgt are not right.');
        if (level === 0) {
            if (r.parent_id !== null)
                bad('a department has no parent.');
            continue;
        }
        const parent = r.parent_id === null ? undefined : byId.get(r.parent_id);
        if (!parent)
            bad(`its parent ${String(r.parent_id)} is not in the file.`);
        else if (parent.type !== place_entity_1.PLACE_TYPES[level - 1])
            bad(`a ${r.type} belongs in a ${place_entity_1.PLACE_TYPES[level - 1]}, not in a ${parent.type}.`);
        else if (!(parent.lft < r.lft && r.rgt < parent.rgt))
            bad('lft and rgt are not inside those of its parent.');
    }
    return problems;
}
const FIELDS = ['type', 'kind', 'name', 'name_g', 'wing', 'parent_id', 'lft', 'rgt', 'is_pr_mandal', 'reg_no', 'print_order'];
async function importPlaces(m, rows) {
    const problems = placeProblems(rows);
    if (problems.length) {
        const more = problems.length > 20 ? `\n... and ${problems.length - 20} more` : '';
        throw new Error(`The list has ${problems.length} fault(s), nothing was saved:\n${problems.slice(0, 20).join('\n')}${more}`);
    }
    const values = FIELDS.map((f) => `EXCLUDED.${f}`).join(', ');
    const saved = await m.query(`INSERT INTO place_master AS p (id, ${FIELDS.join(', ')})
     SELECT id, ${FIELDS.join(', ')} FROM jsonb_to_recordset($1::jsonb) AS r(
       id int, type text, kind text, name text, name_g text, wing text, parent_id int,
       lft int, rgt int, is_pr_mandal boolean, reg_no text, print_order numeric)
     ON CONFLICT (id) DO UPDATE SET (${FIELDS.join(', ')}, updated_at) = ROW(${values}, now())
       WHERE (${FIELDS.map((f) => `p.${f}`).join(', ')}) IS DISTINCT FROM (${values})
     RETURNING (xmax = 0) AS added`, [JSON.stringify(rows)]);
    const added = saved.filter((s) => s.added).length;
    const [{ n }] = await m.query(`SELECT count(*)::int AS n FROM place_master`);
    return { added, updated: saved.length - added, same: rows.length - saved.length, notInFile: n - rows.length };
}
async function run() {
    const [file, name] = process.argv.slice(2);
    const { default: dataSource } = await Promise.resolve().then(() => __importStar(require('./data-source')));
    const subdomain = (name || process.env.SINGLE_WORKSPACE || '').trim().toLowerCase();
    if (!file)
        throw new Error('Give the file with the places.');
    if (!subdomain)
        throw new Error('Name the workspace: set SINGLE_WORKSPACE or give it as the second argument.');
    const rows = JSON.parse((0, fs_1.readFileSync)(file, 'utf8'));
    await dataSource.initialize();
    try {
        const [tenant] = await dataSource.query(`SELECT schema_name FROM public.tenants WHERE subdomain = $1 AND deleted_at IS NULL`, [subdomain]);
        if (!tenant)
            throw new Error(`No workspace named "${subdomain}".`);
        const r = await dataSource.transaction(async (m) => {
            await m.query(`SELECT set_config('search_path', $1, true)`, [`"${tenant.schema_name}", public`]);
            return importPlaces(m, rows);
        });
        console.log(`Places in "${subdomain}": ${r.added} added, ${r.updated} updated, ${r.same} unchanged, ${r.notInFile} in the table but not in the file.`);
    }
    finally {
        await dataSource.destroy();
    }
}
if (require.main === module) {
    run().catch((err) => {
        console.error(`places-import failed: ${err.message ?? err}`);
        process.exit(1);
    });
}
//# sourceMappingURL=places-import.js.map