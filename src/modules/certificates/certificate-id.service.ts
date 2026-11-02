// src/modules/certificates/certificate-id.service.ts
import { Injectable } from '@nestjs/common';
import { randomInt } from 'crypto';
import { EntityManager } from 'typeorm';

/** Letters and digits with no look-alikes (no 0/O, 1/I/L): 31 symbols. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;
/** A taken code is already about one in billions; five in a row means something is wrong. */
const MAX_TRIES = 5;

/**
 * Generates the certificate_id_text: CERT-{PREFIX}-{YEAR}-{CODE}, CODE being 8 random
 * characters (SEC49). A running number let anyone count through a company's certificates
 * on the public verify page and list its learners; a random code cannot be guessed.
 * IDs issued before this keep their CERT-{PREFIX}-{YEAR}-{000123} form and still verify.
 *
 * Unique by the database, not by chance: the code is claimed in
 * public.certificate_verification_index (primary key across all workspaces) the moment it
 * is made, in the issuing transaction. A taken code is simply drawn again; if issuing
 * fails, the claim is undone with it.
 */
@Injectable()
export class CertificateIdService {
  /** Reserve a new, unique ID for the current tenant + year. Runs inside the tenant `m`. */
  async next(m: EntityManager, year = new Date().getFullYear()): Promise<string> {
    const schema = (await m.query(`SELECT current_schema() AS s`))[0].s as string;
    const prefixRow = (await m.query(
      `SELECT certificate_prefix FROM public.tenants WHERE schema_name = $1 LIMIT 1`,
      [schema],
    ))[0];
    const prefix = (prefixRow?.certificate_prefix as string) || 'ELV';

    for (let i = 0; i < MAX_TRIES; i++) {
      const id = `CERT-${prefix}-${year}-${this.randomCode()}`;
      // The issuer fills in the real status and expiry with its own upsert (syncIndex).
      const claimed: unknown[] = await m.query(
        `INSERT INTO public.certificate_verification_index (certificate_id_text, tenant_schema, status, updated_at)
         VALUES ($1, $2, 'active', now())
         ON CONFLICT (certificate_id_text) DO NOTHING
         RETURNING certificate_id_text`,
        [id, schema],
      );
      if (claimed.length) return id;
    }
    throw new Error(`Could not reserve a unique certificate ID after ${MAX_TRIES} tries`);
  }

  /** 8 characters, each drawn by the crypto random generator. */
  protected randomCode(): string {
    let s = '';
    for (let i = 0; i < CODE_LENGTH; i++) s += ALPHABET[randomInt(ALPHABET.length)];
    return s;
  }
}
