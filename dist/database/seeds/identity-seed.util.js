"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.upsertSeedIdentity = upsertSeedIdentity;
const email_crypto_1 = require("../../common/crypto/email-crypto");
async function upsertSeedIdentity(ds, email, passwordHash) {
    const norm = (0, email_crypto_1.normalizeEmail)(email);
    const rows = (await ds.query(`INSERT INTO public.identities (email_hash, email_enc, password_hash, password_changed_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (email_hash) DO UPDATE SET
       password_hash = EXCLUDED.password_hash,
       password_changed_at = now(),
       must_change_password = FALSE,
       failed_login_count = 0,
       last_failed_login_at = NULL,
       locked_until = NULL,
       updated_at = now()
     RETURNING id`, [(0, email_crypto_1.emailHash)(norm), (0, email_crypto_1.encryptEmail)(norm), passwordHash]));
    return rows[0].id;
}
//# sourceMappingURL=identity-seed.util.js.map