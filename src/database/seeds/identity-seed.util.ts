// src/database/seeds/identity-seed.util.ts
//
// Seed-only helper: create or refresh a person's login (public.identities,
// DEC-23) with a known password, clearing any lockout. Dev seeds deliberately
// overwrite the password; app code must use IdentityService instead.
import { DataSource } from 'typeorm';
import { emailHash, encryptEmail, normalizeEmail } from '../../common/crypto/email-crypto';

export async function upsertSeedIdentity(
  ds: DataSource,
  email: string,
  passwordHash: string,
): Promise<string> {
  const norm = normalizeEmail(email);
  const rows = (await ds.query(
    `INSERT INTO public.identities (email_hash, email_enc, password_hash, password_changed_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (email_hash) DO UPDATE SET
       password_hash = EXCLUDED.password_hash,
       password_changed_at = now(),
       must_change_password = FALSE,
       failed_login_count = 0,
       last_failed_login_at = NULL,
       locked_until = NULL,
       updated_at = now()
     RETURNING id`,
    [emailHash(norm), encryptEmail(norm), passwordHash],
  )) as Array<{ id: string }>;
  return rows[0].id;
}
