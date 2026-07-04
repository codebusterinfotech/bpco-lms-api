// src/modules/certificates/certificate-id.service.ts
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

/**
 * Generates the human-readable certificate_id_text: CERT-{PREFIX}-{YEAR}-{SEQ}.
 * SEQ is a per-tenant, per-year atomic counter in public.certificate_id_counters.
 */
@Injectable()
export class CertificateIdService {
  /** Reserve the next sequential ID for the current tenant + year. Runs inside the tenant `m`. */
  async next(m: EntityManager, year = new Date().getFullYear()): Promise<string> {
    const schema = (await m.query(`SELECT current_schema() AS s`))[0].s as string;
    const prefixRow = (await m.query(
      `SELECT certificate_prefix FROM public.tenants WHERE schema_name = $1 LIMIT 1`,
      [schema],
    ))[0];
    const prefix = (prefixRow?.certificate_prefix as string) || 'ELV';

    // Atomic reserve: seq used = next_seq - 1 after the upsert increments it.
    const seqRow = (await m.query(
      `INSERT INTO public.certificate_id_counters (tenant_schema, year, next_seq)
       VALUES ($1, $2, 2)
       ON CONFLICT (tenant_schema, year)
       DO UPDATE SET next_seq = certificate_id_counters.next_seq + 1
       RETURNING next_seq - 1 AS seq`,
      [schema, year],
    ))[0];
    const seq = Number(seqRow.seq);
    return `CERT-${prefix}-${year}-${String(seq).padStart(6, '0')}`;
  }
}
