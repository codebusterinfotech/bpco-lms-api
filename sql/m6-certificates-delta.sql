-- =============================================================================
-- Elevity Hub M6 Certificates — additive delta (reconciled to the live schema)
-- =============================================================================
-- Differences from the handover schema-delta.sql, to fit what actually exists:
--   * No `assets` table here → signature/logo stored as Bunny storage keys.
--   * No `tenant_settings` table → `certificates_enabled` lives on public.tenants.
--   * M4 `certificates` table kept intact; M6 columns ADDED (nothing dropped).
--   * courses.certificate_trigger kept (M4 still reads it); issues_certificate added.
-- Idempotent. Public section runs once; tenant section runs per schema.
-- =============================================================================

-- ---- PUBLIC ----------------------------------------------------------------
ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS certificate_prefix VARCHAR(6);
UPDATE public.tenants
  SET certificate_prefix = UPPER(REGEXP_REPLACE(SUBSTRING(subdomain FROM 1 FOR 6), '[^A-Za-z0-9]', '', 'g'))
  WHERE certificate_prefix IS NULL OR certificate_prefix = '';
ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS certificates_enabled BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS public.certificate_id_counters (
  tenant_schema VARCHAR(100) NOT NULL,
  year          INTEGER      NOT NULL,
  next_seq      INTEGER      NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_schema, year),
  CONSTRAINT chk_next_seq_positive CHECK (next_seq > 0),
  CONSTRAINT chk_year_reasonable   CHECK (year BETWEEN 2020 AND 2100)
);

CREATE TABLE IF NOT EXISTS public.certificate_verification_index (
  certificate_id_text VARCHAR(40)  NOT NULL PRIMARY KEY,
  tenant_schema       VARCHAR(100) NOT NULL,
  status              VARCHAR(15)  NOT NULL,
  expires_at          TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_verification_status CHECK (status IN ('active','expired','revoked'))
);
CREATE INDEX IF NOT EXISTS idx_verification_expires_active
  ON public.certificate_verification_index (expires_at) WHERE status = 'active';
