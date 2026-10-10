// src/database/migrations/public/1830000000000-drop-unused-billing.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * BP-4.1 (DEC-8): billing state lives in the marketing DB. The LMS keeps only
 * the per-tenant limits / status on public.tenants. These four tables were
 * never used. `down` recreates them empty, as in sql/public-schema.sql.
 */
export class DropUnusedBilling1830000000000 implements MigrationInterface {
  name = 'DropUnusedBilling1830000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS public.invoice_payments`);
    await queryRunner.query(`DROP TABLE IF EXISTS public.invoices`);
    await queryRunner.query(`DROP TABLE IF EXISTS public.billing_overrides`);
    await queryRunner.query(`DROP TABLE IF EXISTS public.tenant_subscriptions`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.tenant_subscriptions (
        id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        tenant_id                UUID UNIQUE NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plan_id                  UUID NOT NULL REFERENCES public.plans(id),
        status                   VARCHAR(20) NOT NULL DEFAULT 'active'
                                 CHECK (status IN ('active','past_due','cancelled','expired','paused')),
        billing_cycle            VARCHAR(10) NOT NULL DEFAULT 'monthly'
                                 CHECK (billing_cycle IN ('monthly','yearly')),
        current_period_start     TIMESTAMPTZ,
        current_period_end       TIMESTAMPTZ,
        razorpay_customer_id     VARCHAR(255),
        razorpay_subscription_id VARCHAR(255),
        cancel_at_period_end     BOOLEAN NOT NULL DEFAULT false,
        cancelled_at             TIMESTAMPTZ,
        failed_payment_count     INT NOT NULL DEFAULT 0,
        last_payment_failed_at   TIMESTAMPTZ,
        created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_tenant_subs_tenant ON public.tenant_subscriptions(tenant_id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_tenant_subs_status ON public.tenant_subscriptions(status)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_tenant_subs_period ON public.tenant_subscriptions(current_period_end)`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.billing_overrides (
        id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        tenant_id            UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        override_type        VARCHAR(25) NOT NULL
                             CHECK (override_type IN ('manual_hold','billing_override','grace_extension')),
        custom_price_inr     DECIMAL(10,2),
        custom_max_users     INT,
        custom_storage_gb    INT,
        grace_extra_days     INT,
        is_active            BOOLEAN NOT NULL DEFAULT true,
        expires_at           TIMESTAMPTZ,
        reason               TEXT NOT NULL,
        applied_by           UUID NOT NULL REFERENCES public.super_admins(id),
        created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
        revoked_at           TIMESTAMPTZ,
        revoked_by           UUID REFERENCES public.super_admins(id)
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_billing_overrides_tenant ON public.billing_overrides(tenant_id, is_active)`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_billing_overrides_expires ON public.billing_overrides(expires_at) WHERE expires_at IS NOT NULL AND is_active`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.invoices (
        id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        tenant_id                UUID NOT NULL REFERENCES public.tenants(id),
        invoice_number           VARCHAR(50) UNIQUE NOT NULL,
        period_start             DATE NOT NULL,
        period_end               DATE NOT NULL,
        plan_id                  UUID NOT NULL REFERENCES public.plans(id),
        subtotal_inr             DECIMAL(10,2) NOT NULL,
        discount_inr             DECIMAL(10,2) NOT NULL DEFAULT 0,
        cgst_percent             DECIMAL(5,2) NOT NULL DEFAULT 9.00,
        sgst_percent             DECIMAL(5,2) NOT NULL DEFAULT 9.00,
        igst_percent             DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        cgst_inr                 DECIMAL(10,2) NOT NULL DEFAULT 0,
        sgst_inr                 DECIMAL(10,2) NOT NULL DEFAULT 0,
        igst_inr                 DECIMAL(10,2) NOT NULL DEFAULT 0,
        total_inr                DECIMAL(10,2) NOT NULL,
        status                   VARCHAR(20) NOT NULL DEFAULT 'draft'
                                 CHECK (status IN ('draft','sent','paid','overdue','cancelled','refunded')),
        due_date                 DATE NOT NULL,
        sent_at                  TIMESTAMPTZ,
        paid_at                  TIMESTAMPTZ,
        razorpay_invoice_id      VARCHAR(255),
        tenant_name_snapshot     VARCHAR(255) NOT NULL,
        tenant_gst_snapshot      VARCHAR(20),
        tenant_address_snapshot  TEXT,
        notes                    TEXT,
        pdf_url                  TEXT,
        created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_invoices_tenant ON public.invoices(tenant_id, period_end DESC)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_invoices_status ON public.invoices(status, due_date)`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.invoice_payments (
        id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        invoice_id               UUID NOT NULL REFERENCES public.invoices(id),
        tenant_id                UUID NOT NULL REFERENCES public.tenants(id),
        amount_inr               DECIMAL(10,2) NOT NULL,
        method                   VARCHAR(20) NOT NULL
                                 CHECK (method IN ('razorpay','bank_transfer','upi','cheque','cash','adjustment','other')),
        razorpay_payment_id      VARCHAR(255),
        razorpay_order_id        VARCHAR(255),
        reference_number         VARCHAR(255),
        payment_date             DATE NOT NULL,
        notes                    TEXT,
        recorded_by              UUID REFERENCES public.super_admins(id),
        is_refund                BOOLEAN NOT NULL DEFAULT false,
        refund_for_payment_id    UUID REFERENCES public.invoice_payments(id),
        razorpay_refund_id       VARCHAR(255),
        created_at               TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_invoice_payments_invoice ON public.invoice_payments(invoice_id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_invoice_payments_tenant ON public.invoice_payments(tenant_id, payment_date DESC)`);
  }
}
