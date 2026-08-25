CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "unaccent";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";              -- for fuzzy search prefix matching


-- =============================================================================
--
--  PART 1: PUBLIC SCHEMA
--
-- =============================================================================

SET search_path TO public;

-- -----------------------------------------------------------------------------
-- 1.1 TENANTS
-- §5.1 multi-tenancy, §8 demo/sandbox, §9 onboarding, §25 billing
-- -----------------------------------------------------------------------------
CREATE TABLE tenants (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name                 VARCHAR(255) NOT NULL,
    subdomain            VARCHAR(100) UNIQUE NOT NULL,
    schema_name          VARCHAR(100) UNIQUE NOT NULL,
    -- Discriminator: paid (Starter/Growth), enterprise, sandbox (24h admin try),
    -- demo (single shared demo tenant for learner demo at demo.elevityhub.com)
    kind                 VARCHAR(20) NOT NULL
                         CHECK (kind IN ('paid','enterprise','sandbox','demo')),
    -- Lifecycle status
    status               VARCHAR(20) NOT NULL DEFAULT 'active'
                         CHECK (status IN ('active','read_only','suspended','deleted')),
    -- Plan + billing country (FK added after plans table is created)
    plan_id              UUID,
    billing_country      VARCHAR(2) DEFAULT 'IN',          -- ISO 3166-1 alpha-2; drives suspicious login (§29.6)
    -- Branding mirrored here for pre-auth render (login page logo). Tenant-side
    -- master copy lives in tenant_settings; app layer keeps both in sync.
    logo_url             TEXT,
    primary_color        VARCHAR(7) DEFAULT '#2563EB',
    -- Auth config (§6.8). On public so central login can read without opening tenant schema.
    auth_mode            VARCHAR(20) NOT NULL DEFAULT 'both'
                         CHECK (auth_mode IN ('password_only','google_only','both')),
    -- Sandbox/demo lifecycle
    expires_at           TIMESTAMPTZ,                       -- non-null for sandbox/demo
    deletes_at           TIMESTAMPTZ,                       -- hard-delete deadline (sandbox: expires_at + 24h)
    -- Suspension
    suspended_at         TIMESTAMPTZ,
    suspended_reason     TEXT,
    -- Meta
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at           TIMESTAMPTZ
);

CREATE INDEX idx_tenants_subdomain  ON tenants(subdomain) WHERE deleted_at IS NULL;
CREATE INDEX idx_tenants_kind       ON tenants(kind, status);
CREATE INDEX idx_tenants_expires    ON tenants(expires_at) WHERE kind IN ('sandbox','demo');
CREATE INDEX idx_tenants_deletes    ON tenants(deletes_at) WHERE deletes_at IS NOT NULL;


-- -----------------------------------------------------------------------------
-- 1.2 SUBDOMAIN RESERVATIONS  §9.1
-- 15-min lock during paid signup checkout. Expired rows cleaned by nightly job.
-- -----------------------------------------------------------------------------
CREATE TABLE subdomain_reservations (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    subdomain    VARCHAR(100) UNIQUE NOT NULL,
    email        VARCHAR(255) NOT NULL,
    expires_at   TIMESTAMPTZ NOT NULL,                       -- created_at + 15 min
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_subdomain_reservations_expires ON subdomain_reservations(expires_at);


-- -----------------------------------------------------------------------------
-- 1.3 USER DIRECTORY  §6.2, §6.3 (workspace picker)
-- Cross-tenant (email_hash → tenant) lookup. One row per (email × tenant).
-- Password hashes stay in tenant.users (single source of truth).
-- -----------------------------------------------------------------------------
CREATE TABLE user_directory (
    id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    -- Email at rest — same scheme as tenant.users (src/common/crypto/email-crypto.ts).
    email_enc         TEXT NOT NULL,
    email_hash        CHAR(64) NOT NULL,
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    tenant_user_id    UUID NOT NULL,                         -- references tenant.users(id) (cross-schema, app-enforced)
    status            VARCHAR(20) NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active','locked','deactivated','pending_invite')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (email_hash, tenant_id)
);
CREATE INDEX idx_user_directory_email  ON user_directory(email_hash) WHERE status = 'active';
CREATE INDEX idx_user_directory_tenant ON user_directory(tenant_id);


-- -----------------------------------------------------------------------------
-- 1.4 SUPER ADMINS  §7.1 Code Buster platform owners
-- -----------------------------------------------------------------------------
CREATE TABLE super_admins (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name                 VARCHAR(255) NOT NULL,
    email                VARCHAR(255) UNIQUE NOT NULL,
    password_hash        VARCHAR(255) NOT NULL,
    status               VARCHAR(20) NOT NULL DEFAULT 'active'
                         CHECK (status IN ('active','locked','deactivated')),
    failed_login_count   INT NOT NULL DEFAULT 0,
    locked_until         TIMESTAMPTZ,
    last_login_at        TIMESTAMPTZ,
    -- Optional IP allowlist (§6.10) stored as JSONB array of CIDR strings
    ip_allowlist         JSONB DEFAULT '[]'::jsonb,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- -----------------------------------------------------------------------------
-- 1.5 SUPER ADMIN SESSIONS  §6.10
-- Separate from tenant.sessions; no 3-cap, no eviction.
-- -----------------------------------------------------------------------------
CREATE TABLE super_admin_sessions (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    super_admin_id      UUID NOT NULL REFERENCES super_admins(id) ON DELETE CASCADE,
    access_token_jti    VARCHAR(64) UNIQUE NOT NULL,
    refresh_token_hash  VARCHAR(255) UNIQUE NOT NULL,
    ip_address          INET NOT NULL,
    user_agent          TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_active_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at          TIMESTAMPTZ NOT NULL,
    revoked_at          TIMESTAMPTZ
);
CREATE INDEX idx_sa_sessions_admin ON super_admin_sessions(super_admin_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_sa_sessions_jti   ON super_admin_sessions(access_token_jti) WHERE revoked_at IS NULL;


-- -----------------------------------------------------------------------------
-- 1.6 PLANS (Central Plan Configuration)  §25.1, §26.1
-- Plan attributes read LIVE; changes apply platform-wide to all tenants.
-- Per-tenant grandfathering done via billing_overrides.
-- -----------------------------------------------------------------------------
CREATE TABLE plans (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code                 VARCHAR(50) UNIQUE NOT NULL,           -- 'starter','growth','enterprise'
    name                 VARCHAR(100) NOT NULL,
    -- Quotas
    max_users            INT NOT NULL DEFAULT 0,                -- 0 = unlimited
    storage_gb           INT NOT NULL DEFAULT 5,
    -- Pricing (INR)
    price_monthly_inr    DECIMAL(10,2) NOT NULL DEFAULT 0,
    price_yearly_inr     DECIMAL(10,2) NOT NULL DEFAULT 0,
    -- Billing path
    billing_path         VARCHAR(20) NOT NULL DEFAULT 'self_serve'
                         CHECK (billing_path IN ('self_serve','manual_invoice')),
    -- Feature flags (extensible JSONB)
    features             JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- Visibility
    is_active            BOOLEAN NOT NULL DEFAULT true,
    is_public            BOOLEAN NOT NULL DEFAULT true,         -- shown on pricing page
    sort_order           INT NOT NULL DEFAULT 0,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_plans_active ON plans(is_active, is_public, sort_order);

-- Now back-fill the FK on tenants
ALTER TABLE tenants ADD CONSTRAINT fk_tenants_plan FOREIGN KEY (plan_id) REFERENCES plans(id);


-- -----------------------------------------------------------------------------
-- 1.7 TENANT SUBSCRIPTIONS  §25
-- Current subscription state per tenant. Historical changes go to audit logs.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_subscriptions (
    id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id                UUID UNIQUE NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    plan_id                  UUID NOT NULL REFERENCES plans(id),
    status                   VARCHAR(20) NOT NULL DEFAULT 'active'
                             CHECK (status IN ('active','past_due','cancelled','expired','paused')),
    billing_cycle            VARCHAR(10) NOT NULL DEFAULT 'monthly'
                             CHECK (billing_cycle IN ('monthly','yearly')),
    current_period_start     TIMESTAMPTZ,
    current_period_end       TIMESTAMPTZ,
    -- Razorpay
    razorpay_customer_id     VARCHAR(255),
    razorpay_subscription_id VARCHAR(255),
    -- Cancellation
    cancel_at_period_end     BOOLEAN NOT NULL DEFAULT false,
    cancelled_at             TIMESTAMPTZ,
    -- Failed payment retry tracking (§25.5)
    failed_payment_count     INT NOT NULL DEFAULT 0,
    last_payment_failed_at   TIMESTAMPTZ,
    -- Meta
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_tenant_subs_tenant ON tenant_subscriptions(tenant_id);
CREATE INDEX idx_tenant_subs_status ON tenant_subscriptions(status);
CREATE INDEX idx_tenant_subs_period ON tenant_subscriptions(current_period_end);


-- -----------------------------------------------------------------------------
-- 1.8 BILLING OVERRIDES  §25.6
-- Super Admin per-tenant overrides: manual_hold / billing_override / grace_extension.
-- -----------------------------------------------------------------------------
CREATE TABLE billing_overrides (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id            UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    override_type        VARCHAR(25) NOT NULL
                         CHECK (override_type IN ('manual_hold','billing_override','grace_extension')),
    -- For billing_override: optional custom values (NULL = use plan default)
    custom_price_inr     DECIMAL(10,2),
    custom_max_users     INT,
    custom_storage_gb    INT,
    -- For grace_extension: extra days before suspension
    grace_extra_days     INT,
    -- Lifecycle
    is_active            BOOLEAN NOT NULL DEFAULT true,
    expires_at           TIMESTAMPTZ,                           -- NULL = indefinite
    reason               TEXT NOT NULL,
    applied_by           UUID NOT NULL REFERENCES super_admins(id),
    -- Meta
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at           TIMESTAMPTZ,
    revoked_by           UUID REFERENCES super_admins(id)
);
CREATE INDEX idx_billing_overrides_tenant ON billing_overrides(tenant_id, is_active);
CREATE INDEX idx_billing_overrides_expires ON billing_overrides(expires_at) WHERE expires_at IS NOT NULL AND is_active;


-- -----------------------------------------------------------------------------
-- 1.9 INVOICES  §25.8 GST, §25.7 manual enterprise
-- Both Razorpay-generated and manually issued enterprise invoices.
-- -----------------------------------------------------------------------------
CREATE TABLE invoices (
    id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id                UUID NOT NULL REFERENCES tenants(id),
    invoice_number           VARCHAR(50) UNIQUE NOT NULL,        -- format: ELV-YYYYMM-NNNNN
    -- Billing period
    period_start             DATE NOT NULL,
    period_end               DATE NOT NULL,
    plan_id                  UUID NOT NULL REFERENCES plans(id),
    -- Amounts (INR)
    subtotal_inr             DECIMAL(10,2) NOT NULL,
    discount_inr             DECIMAL(10,2) NOT NULL DEFAULT 0,
    cgst_percent             DECIMAL(5,2) NOT NULL DEFAULT 9.00,
    sgst_percent             DECIMAL(5,2) NOT NULL DEFAULT 9.00,
    igst_percent             DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    cgst_inr                 DECIMAL(10,2) NOT NULL DEFAULT 0,
    sgst_inr                 DECIMAL(10,2) NOT NULL DEFAULT 0,
    igst_inr                 DECIMAL(10,2) NOT NULL DEFAULT 0,
    total_inr                DECIMAL(10,2) NOT NULL,
    -- Status
    status                   VARCHAR(20) NOT NULL DEFAULT 'draft'
                             CHECK (status IN ('draft','sent','paid','overdue','cancelled','refunded')),
    due_date                 DATE NOT NULL,
    sent_at                  TIMESTAMPTZ,
    paid_at                  TIMESTAMPTZ,
    -- Razorpay
    razorpay_invoice_id      VARCHAR(255),
    -- Snapshots (frozen at issue time)
    tenant_name_snapshot     VARCHAR(255) NOT NULL,
    tenant_gst_snapshot      VARCHAR(20),
    tenant_address_snapshot  TEXT,
    -- Meta
    notes                    TEXT,
    pdf_url                  TEXT,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_invoices_tenant   ON invoices(tenant_id, period_end DESC);
CREATE INDEX idx_invoices_status   ON invoices(status, due_date);


-- -----------------------------------------------------------------------------
-- 1.10 INVOICE PAYMENTS  §25
-- Payments against invoices (Razorpay captures or manual entries).
-- -----------------------------------------------------------------------------
CREATE TABLE invoice_payments (
    id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    invoice_id               UUID NOT NULL REFERENCES invoices(id),
    tenant_id                UUID NOT NULL REFERENCES tenants(id),
    amount_inr               DECIMAL(10,2) NOT NULL,
    method                   VARCHAR(20) NOT NULL
                             CHECK (method IN ('razorpay','bank_transfer','upi','cheque','cash','adjustment','other')),
    -- Razorpay refs
    razorpay_payment_id      VARCHAR(255),
    razorpay_order_id        VARCHAR(255),
    -- Manual entry refs
    reference_number         VARCHAR(255),
    payment_date             DATE NOT NULL,
    notes                    TEXT,
    recorded_by              UUID REFERENCES super_admins(id), -- NULL for Razorpay webhook captures
    -- Refund tracking
    is_refund                BOOLEAN NOT NULL DEFAULT false,
    refund_for_payment_id    UUID REFERENCES invoice_payments(id),
    razorpay_refund_id       VARCHAR(255),
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_invoice_payments_invoice ON invoice_payments(invoice_id);
CREATE INDEX idx_invoice_payments_tenant  ON invoice_payments(tenant_id, payment_date DESC);


-- -----------------------------------------------------------------------------
-- 1.11 PLATFORM SETTINGS  §2 single-row config
-- -----------------------------------------------------------------------------
CREATE TABLE platform_settings (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    platform_name               VARCHAR(255) NOT NULL DEFAULT 'Elevity Hub',
    platform_logo_url           TEXT,
    -- Default trial behaviour (sandbox & demo lifetimes)
    sandbox_active_hours        INT NOT NULL DEFAULT 24,
    sandbox_grace_hours         INT NOT NULL DEFAULT 24,
    sandbox_storage_mb          INT NOT NULL DEFAULT 1024,
    demo_user_ttl_hours         INT NOT NULL DEFAULT 24,
    -- Failed payment policy (§25.5)
    payment_retry_count         INT NOT NULL DEFAULT 3,
    payment_retry_days          INT NOT NULL DEFAULT 7,
    suspension_grace_days       INT NOT NULL DEFAULT 30,
    -- Email infra (Resend)
    resend_from_email           VARCHAR(255) NOT NULL DEFAULT 'noreply@elevityhub.com',
    resend_webhook_secret       VARCHAR(255),                   -- encrypted at rest
    resend_api_key_enc          TEXT,                           -- encrypted at rest
    -- Razorpay
    razorpay_key_id             VARCHAR(255),
    razorpay_key_secret_enc     TEXT,                           -- encrypted at rest
    razorpay_webhook_secret_enc TEXT,
    -- Video pipeline credentials (provider-agnostic JSONB blob)
    video_provider              VARCHAR(20) NOT NULL DEFAULT 'bunny'
                                CHECK (video_provider IN ('bunny','aws','vimeo','mux','cloudflare')),
    video_provider_config       JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- Object storage (S3 or compatible)
    storage_provider            VARCHAR(20) NOT NULL DEFAULT 'aws_s3'
                                CHECK (storage_provider IN ('aws_s3','r2','wasabi','digitalocean_spaces')),
    storage_provider_config     JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- Per-user email rate cap (§23.7)
    email_cap_per_user_per_24h  INT NOT NULL DEFAULT 5,
    -- Per-IP signup rate cap (§8.3)
    signup_cap_per_ip_per_day   INT NOT NULL DEFAULT 5,
    -- Meta
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by                  UUID REFERENCES super_admins(id),
    -- Enforce single row
    is_singleton                BOOLEAN NOT NULL DEFAULT true UNIQUE CHECK (is_singleton = true)
);


-- -----------------------------------------------------------------------------
-- 1.12 SYSTEM CONFIG (Platform-wide file size limits and tunables)  §26.6
-- Adjustable via Super Admin without code changes.
-- -----------------------------------------------------------------------------
CREATE TABLE system_config (
    key              VARCHAR(100) PRIMARY KEY,
    value            JSONB NOT NULL,
    description      TEXT,
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by       UUID REFERENCES super_admins(id)
);


-- -----------------------------------------------------------------------------
-- 1.13 PLATFORM AUDIT LOGS  §31 Super Admin audit trail
-- -----------------------------------------------------------------------------
CREATE TABLE platform_audit_logs (
    id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    super_admin_id     UUID REFERENCES super_admins(id),
    action             VARCHAR(100) NOT NULL,
    entity_type        VARCHAR(100),
    entity_id          UUID,
    target_tenant_id   UUID REFERENCES tenants(id),
    details            JSONB,
    before_value       JSONB,
    after_value        JSONB,
    ip_address         INET,
    user_agent         TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_platform_audit_created ON platform_audit_logs(created_at DESC);
CREATE INDEX idx_platform_audit_admin   ON platform_audit_logs(super_admin_id, created_at DESC);
CREATE INDEX idx_platform_audit_tenant  ON platform_audit_logs(target_tenant_id, created_at DESC);
CREATE INDEX idx_platform_audit_action  ON platform_audit_logs(action, created_at DESC);


-- -----------------------------------------------------------------------------
-- 1.14 NOTIFICATION EVENT TYPES  §23.2 canonical 26-event catalog
-- Static seed table; rarely changes. Per-tenant overrides go to tenant_notification_settings.
-- -----------------------------------------------------------------------------
CREATE TABLE notification_event_types (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_key            VARCHAR(50) UNIQUE NOT NULL,
    display_name         VARCHAR(100) NOT NULL,
    category             VARCHAR(30) NOT NULL,                 -- 'auth','course','quiz','certificate','team','billing','session','system'
    default_recipient    VARCHAR(50) NOT NULL,                 -- 'user','learner','manager','tenant_admin','all_tenant_admins','learner_and_manager','user_and_tenant_admin','affected_user'
    default_channels     JSONB NOT NULL,                       -- ["in_app"] or ["email"] or ["in_app","email"]
    is_mandatory         BOOLEAN NOT NULL DEFAULT false,       -- cannot be disabled by tenant
    is_email_mandatory   BOOLEAN NOT NULL DEFAULT false,       -- email channel cannot be disabled even if event is toggleable
    sort_order           INT NOT NULL DEFAULT 0,
    description          TEXT
);


-- -----------------------------------------------------------------------------
-- 1.15 NOTIFICATION TEMPLATES  §23.6 (Resend)
-- Email templates for the 4 email-eligible events; in-app messages built in code.
-- -----------------------------------------------------------------------------
CREATE TABLE notification_templates (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    template_key         VARCHAR(100) UNIQUE NOT NULL,         -- matches event_key for email-eligible events
    channel              VARCHAR(10) NOT NULL DEFAULT 'email'
                         CHECK (channel IN ('email')),         -- in-app uses code, only email here
    subject              VARCHAR(255) NOT NULL,
    body_html            TEXT NOT NULL,
    body_text            TEXT NOT NULL,
    variables            JSONB NOT NULL DEFAULT '[]'::jsonb,   -- list of variable names used
    is_active            BOOLEAN NOT NULL DEFAULT true,
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- -----------------------------------------------------------------------------
-- 1.16 CERTIFICATE REGISTRY  §18.6 public verification
-- Global lookup so the public /verify/{cert_id} page can route to the right tenant.
-- -----------------------------------------------------------------------------
CREATE TABLE certificate_registry (
    certificate_id       VARCHAR(24) PRIMARY KEY,              -- format: ELV-XXXX-XXXX-XXXX
    tenant_id            UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    tenant_schema        VARCHAR(100) NOT NULL,
    -- Cached for performance on the verification page (still authoritative in tenant.certificates)
    is_revoked           BOOLEAN NOT NULL DEFAULT false,
    issued_at            TIMESTAMPTZ NOT NULL,
    expires_at           TIMESTAMPTZ,                          -- NULL = no validity period
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_cert_registry_tenant ON certificate_registry(tenant_id);


-- -----------------------------------------------------------------------------
-- 1.17 DEMO SIGNUPS  §8.1, §8.3 abuse prevention
-- One row per email-entry on demo.elevityhub.com. Rate-limited per IP per day.
-- -----------------------------------------------------------------------------
CREATE TABLE demo_signups (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email           VARCHAR(255) NOT NULL,
    ip_address      INET NOT NULL,
    user_agent      TEXT,
    -- Links to the auto-created learner inside the demo tenant
    demo_tenant_id  UUID REFERENCES tenants(id),
    demo_user_id    UUID,                                      -- references tenant.users(id), app-enforced
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at      TIMESTAMPTZ NOT NULL                        -- created_at + 24h
);
CREATE INDEX idx_demo_signups_email   ON demo_signups(email);
CREATE INDEX idx_demo_signups_ip_date ON demo_signups(ip_address, created_at);
CREATE INDEX idx_demo_signups_expires ON demo_signups(expires_at);


-- -----------------------------------------------------------------------------
-- 1.18 SANDBOX SIGNUPS  §8.2, §8.3 abuse prevention
-- One row per sandbox creation. Sandbox tenant FK = the tenant_id created for it.
-- -----------------------------------------------------------------------------
CREATE TABLE sandbox_signups (
    id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email             VARCHAR(255) NOT NULL,
    email_verified    BOOLEAN NOT NULL DEFAULT false,
    verification_token VARCHAR(255),
    ip_address        INET NOT NULL,
    user_agent        TEXT,
    sandbox_tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    verified_at       TIMESTAMPTZ
);
CREATE INDEX idx_sandbox_signups_email      ON sandbox_signups(email);
CREATE INDEX idx_sandbox_signups_ip_date    ON sandbox_signups(ip_address, created_at);
CREATE INDEX idx_sandbox_signups_verif_tok  ON sandbox_signups(verification_token) WHERE verification_token IS NOT NULL;


-- =============================================================================
-- END OF PART 1 (PUBLIC SCHEMA)


-- =============================================================================
-- M6 CERTIFICATES (public / cross-tenant)
-- =============================================================================
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS certificate_prefix VARCHAR(6);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS certificates_enabled BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS certificate_id_counters (
    tenant_schema VARCHAR(100) NOT NULL,
    year          INTEGER      NOT NULL,
    next_seq      INTEGER      NOT NULL DEFAULT 1,
    PRIMARY KEY (tenant_schema, year),
    CONSTRAINT chk_next_seq_positive CHECK (next_seq > 0),
    CONSTRAINT chk_year_reasonable   CHECK (year BETWEEN 2020 AND 2100)
);

CREATE TABLE IF NOT EXISTS certificate_verification_index (
    certificate_id_text VARCHAR(40)  NOT NULL PRIMARY KEY,
    tenant_schema       VARCHAR(100) NOT NULL,
    status              VARCHAR(15)  NOT NULL,
    expires_at          TIMESTAMPTZ,
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_verification_status CHECK (status IN ('active','expired','revoked'))
);
CREATE INDEX IF NOT EXISTS idx_verification_expires_active ON certificate_verification_index (expires_at) WHERE status = 'active';
