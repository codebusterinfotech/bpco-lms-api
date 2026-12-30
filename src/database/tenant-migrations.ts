// src/database/tenant-migrations.ts
//
// Single source of truth for additive schema changes made after the original
// SQL templates. Used by:
//   - migrate-tenants.ts   (every deploy: brings all existing tenants up to date)
//   - TenantProvisioningService (a brand-new tenant gets them immediately, inside
//     its provisioning transaction, so it never waits for the next deploy)
// Every entry must stay additive + idempotent (IF NOT EXISTS / OR REPLACE).
import { BPCO_DESIGNATIONS, designationValuesSql } from './designations-seed';

/** Anything that can run raw SQL: a DataSource or a transaction's EntityManager. */
export interface SqlRunner {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

/**
 * OP137: every sign-out reason a session may hold (same as `RevokedReason` in session.entity.ts).
 * All tenant migrations run again on every deploy, in order, so each entry that sets
 * sessions_revoked_reason_check uses this one full list. An older entry with a shorter list
 * failed on any workspace holding a newer reason and stopped the deploy. Add new reasons here only.
 */
export const SESSION_REVOKED_REASONS = [
  'user_logout', 'evicted_oldest', 'user_revoked', 'admin_revoked', 'expired', 'suspended',
  'email_changed', 'user_deactivated', 'password_changed_self', 'password_set_by_admin', 'refresh_reuse',
].map((r) => `'${r}'`).join(',');

// Each entry returns the DDL for a given schema. Keep additive + idempotent.
export const TENANT_MIGRATIONS: Array<{ name: string; ddl: (schema: string) => string }> = [
  {
    // Bunny video retention: a deleted lesson keeps its row (and so its Bunny
    // video reference) for a grace period, so the deletion can be undone. A
    // scheduled job removes the remote asset once the window lapses.
    //   lessons.deleted_at              — soft delete marker (TypeORM @DeleteDateColumn)
    //   lesson_video.bunny_purged_at    — set once the remote asset is gone, so
    //                                     the purge is idempotent and a restored
    //                                     lesson can be told its video is gone
    //   tenant_settings.bunny_video_delete_after_days — per-tenant retention
    name: 'm-bunny-video-retention',
    ddl: (s) => `
      ALTER TABLE "${s}".lessons ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
      -- Modules too: a module delete used to cascade in Postgres and physically
      -- remove its lessons, taking the Bunny reference with them before the
      -- retention job could ever see it.
      ALTER TABLE "${s}".modules ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
      -- Courses too, so deleting a course also routes its videos through the
      -- retention window instead of being blocked by the lessons FK.
      ALTER TABLE "${s}".courses ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS idx_courses_deleted_at
        ON "${s}".courses(deleted_at) WHERE deleted_at IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_modules_deleted_at
        ON "${s}".modules(deleted_at) WHERE deleted_at IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_lessons_deleted_at
        ON "${s}".lessons(deleted_at) WHERE deleted_at IS NOT NULL;

      ALTER TABLE "${s}".lesson_video ADD COLUMN IF NOT EXISTS bunny_purged_at TIMESTAMPTZ;

      ALTER TABLE "${s}".tenant_settings
        ADD COLUMN IF NOT EXISTS bunny_video_delete_after_days INT NOT NULL DEFAULT 30;
      ALTER TABLE "${s}".tenant_settings
        DROP CONSTRAINT IF EXISTS tenant_settings_bunny_retention_check;
      ALTER TABLE "${s}".tenant_settings
        ADD CONSTRAINT tenant_settings_bunny_retention_check
        CHECK (bunny_video_delete_after_days BETWEEN 1 AND 3650);
    `,
  },
  {
    name: 'm2-invite-tokens',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".invite_tokens (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES "${s}".users(id) ON DELETE CASCADE,
        token_hash VARCHAR(255) NOT NULL,
        token_lookup_hash VARCHAR(64) NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        invalidated_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by UUID NOT NULL REFERENCES "${s}".users(id),
        CHECK (NOT (used_at IS NOT NULL AND invalidated_at IS NOT NULL))
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_invite_tokens_lookup
        ON "${s}".invite_tokens(token_lookup_hash);
      CREATE INDEX IF NOT EXISTS idx_invite_tokens_user_active
        ON "${s}".invite_tokens(user_id) WHERE used_at IS NULL AND invalidated_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_invite_tokens_expires
        ON "${s}".invite_tokens(expires_at) WHERE used_at IS NULL AND invalidated_at IS NULL;
    `,
  },
  {
    // M2 lifecycle actions write revoked_reason values the original 6-value
    // CHECK didn't allow (email_changed / user_deactivated / password_changed_self).
    // New tenants already get the 9-value constraint from the provisioning
    // template; this widens the constraint on already-provisioned schemas.
    // Idempotent: DROP IF EXISTS then re-ADD the same definition.
    name: 'm2-sessions-revoked-reason-widen',
    ddl: (s) => `
      ALTER TABLE "${s}".sessions DROP CONSTRAINT IF EXISTS sessions_revoked_reason_check;
      ALTER TABLE "${s}".sessions ADD CONSTRAINT sessions_revoked_reason_check
        CHECK (revoked_reason IN (${SESSION_REVOKED_REASONS}));
    `,
  },
  {
    // M3 §4: courses.full_description_plain (plain-text projection for M8 FTS).
    // The Course entity maps this column and the authoring flow writes it, but it
    // lives only in the M3 schema-delta — add it to already-provisioned schemas.
    // New tenants get it from the provisioning template. Idempotent.
    name: 'm3-courses-full-description-plain',
    ddl: (s) => `
      ALTER TABLE "${s}".courses ADD COLUMN IF NOT EXISTS full_description_plain TEXT;
    `,
  },
  {
    // M3 dev media pipeline stores uploaded videos locally → provider 'local'.
    // The original CHECK only allowed cloud providers; widen it. Idempotent.
    name: 'm3-lesson-video-provider-local',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_video DROP CONSTRAINT IF EXISTS lesson_video_video_provider_check;
      ALTER TABLE "${s}".lesson_video ADD CONSTRAINT lesson_video_video_provider_check
        CHECK (video_provider IN ('bunny','aws','vimeo','mux','cloudflare','local'));
    `,
  },
  {
    // M4 learner quiz runtime: per-attempt "flagged for review" state (§7 flag endpoint).
    name: 'm4-quiz-attempt-flags',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".quiz_attempt_flags (
        id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        attempt_id   UUID NOT NULL REFERENCES "${s}".quiz_attempts(id) ON DELETE CASCADE,
        question_id  UUID NOT NULL REFERENCES "${s}".quiz_questions(id) ON DELETE CASCADE,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (attempt_id, question_id)
      );
    `,
  },
  {
    // M4 admin quiz analytics (§3) + superadmin recompute (§9): cached aggregate columns.
    name: 'm4-quiz-cached-stats',
    ddl: (s) => `
      ALTER TABLE "${s}".quizzes
        ADD COLUMN IF NOT EXISTS cached_most_missed_question_id UUID
          REFERENCES "${s}".quiz_questions(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS cached_stats_last_recomputed_at TIMESTAMPTZ;
    `,
  },
  {
    // M4 learner lesson progress (§6): completion method + external-link open timestamp.
    name: 'm4-lesson-progress-fields',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_progress
        ADD COLUMN IF NOT EXISTS completion_method VARCHAR(20),
        ADD COLUMN IF NOT EXISTS external_link_opened_at TIMESTAMPTZ;
    `,
  },
  {
    // M6 §2: certificate signatories, templates, and additive columns on the
    // existing certificates + courses tables (M4 columns kept intact).
    name: 'm6-certificates',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".certificate_signatories (
        id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        tenant_id            UUID NOT NULL,
        full_name            VARCHAR(120) NOT NULL,
        designation          VARCHAR(120) NOT NULL,
        signature_storage_key TEXT,
        signature_uploaded_at TIMESTAMPTZ,
        is_default           BOOLEAN NOT NULL DEFAULT FALSE,
        archived_at          TIMESTAMPTZ,
        created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT chk_signatory_names_nonempty_${s} CHECK (LENGTH(TRIM(full_name)) > 0 AND LENGTH(TRIM(designation)) > 0)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_signatory_default_unique
        ON "${s}".certificate_signatories (tenant_id) WHERE archived_at IS NULL AND is_default = TRUE;
      CREATE INDEX IF NOT EXISTS idx_signatory_active
        ON "${s}".certificate_signatories (tenant_id) WHERE archived_at IS NULL;

      CREATE TABLE IF NOT EXISTS "${s}".certificate_templates (
        id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        tenant_id            UUID NOT NULL UNIQUE,
        title                VARCHAR(120) NOT NULL DEFAULT 'Certificate of Completion',
        subtitle             VARCHAR(200) DEFAULT 'for successfully completing',
        secondary_line       VARCHAR(200),
        default_signatory_id UUID REFERENCES "${s}".certificate_signatories(id) ON DELETE SET NULL,
        logo_storage_key     TEXT,
        logo_url             TEXT,
        primary_color_hex    VARCHAR(7) NOT NULL DEFAULT '#0F172A',
        version              INTEGER NOT NULL DEFAULT 1,
        created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT chk_tmpl_title_nonempty_${s} CHECK (LENGTH(TRIM(title)) > 0),
        CONSTRAINT chk_tmpl_color_${s} CHECK (primary_color_hex ~ '^#[0-9A-Fa-f]{6}$')
      );
      INSERT INTO "${s}".certificate_templates (tenant_id)
        SELECT id FROM public.tenants WHERE schema_name = '${s}'
        ON CONFLICT (tenant_id) DO NOTHING;

      -- Additive M6 columns on the existing M4 certificates table.
      ALTER TABLE "${s}".certificates
        ADD COLUMN IF NOT EXISTS certificate_id_text VARCHAR(40),
        ADD COLUMN IF NOT EXISTS template_id UUID,
        ADD COLUMN IF NOT EXISTS template_version INTEGER,
        ADD COLUMN IF NOT EXISTS signatory_id UUID,
        ADD COLUMN IF NOT EXISTS signatory_snapshot JSONB,
        ADD COLUMN IF NOT EXISTS learner_designation_snapshot VARCHAR(120),
        ADD COLUMN IF NOT EXISTS status VARCHAR(15) NOT NULL DEFAULT 'active',
        ADD COLUMN IF NOT EXISTS storage_path TEXT,
        ADD COLUMN IF NOT EXISTS reissue_count INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS last_reissued_at TIMESTAMPTZ;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_certificates_cert_id_text
        ON "${s}".certificates (certificate_id_text) WHERE certificate_id_text IS NOT NULL;

      -- Additive M6 columns on courses (M4 certificate_trigger kept).
      ALTER TABLE "${s}".courses
        ADD COLUMN IF NOT EXISTS issues_certificate BOOLEAN NOT NULL DEFAULT TRUE,
        ADD COLUMN IF NOT EXISTS certificate_template_override_title VARCHAR(120),
        ADD COLUMN IF NOT EXISTS certificate_template_override_subtitle VARCHAR(200),
        ADD COLUMN IF NOT EXISTS certificate_signatory_override_id UUID REFERENCES "${s}".certificate_signatories(id) ON DELETE SET NULL;
    `,
  },
  {
    // M5 §5: CSV export lifecycle. One row per requested export; the CSV is
    // generated and stored, then downloaded via a short-lived signed/API URL.
    name: 'm5-report-exports',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".report_exports (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        report_type VARCHAR(40) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending','ready','failed','expired')),
        filters JSONB NOT NULL DEFAULT '{}'::jsonb,
        row_count INTEGER,
        file_size_bytes BIGINT,
        truncated BOOLEAN NOT NULL DEFAULT false,
        file_path TEXT,
        filename VARCHAR(255),
        error_code VARCHAR(60),
        error_message TEXT,
        requested_by UUID NOT NULL REFERENCES "${s}".users(id) ON DELETE CASCADE,
        requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        completed_at TIMESTAMPTZ,
        expires_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_report_exports_requester
        ON "${s}".report_exports(requested_by, requested_at DESC);
    `,
  },
  {
    name: 'm3-pdf-min-pages-read',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_pdf
        ADD COLUMN IF NOT EXISTS min_pages_read INT
        CHECK (min_pages_read IS NULL OR min_pages_read >= 1);
    `,
  },
  {
    name: 'm3-gallery-min-images-viewed',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_image_gallery
        ADD COLUMN IF NOT EXISTS min_images_viewed INT
        CHECK (min_images_viewed IS NULL OR min_images_viewed >= 1);
    `,
  },
  {
    name: 'm3-course-thumbnail',
    ddl: (s) => `
      ALTER TABLE "${s}".courses ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;
    `,
  },
  {
    name: 'm3-course-sort-order',
    ddl: (s) => `
      ALTER TABLE "${s}".courses ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0;
    `,
  },
  {
    name: 'm3-audio-thumbnail',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_audio ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;
    `,
  },
  {
    // Master switch: allow force-deleting lessons that already have learner
    // progress (erases that progress). Off = current preserve-progress rule.
    name: 'lesson-delete-with-progress-setting',
    ddl: (s) => `
      ALTER TABLE "${s}".tenant_settings
        ADD COLUMN IF NOT EXISTS allow_lesson_delete_with_progress BOOLEAN NOT NULL DEFAULT false;
    `,
  },
  {
    // Tenant branding logo (Settings → Branding) — storage key or local path;
    // rendered top-left on certificates.
    name: 'tenant-branding-logo',
    ddl: (s) => `
      ALTER TABLE "${s}".tenant_settings
        ADD COLUMN IF NOT EXISTS logo_storage_key TEXT;
    `,
  },
  {
    // Email at rest: add the HMAC look-up hash + AES-GCM ciphertext columns
    // alongside the existing plaintext column. Nullable here — scripts/encrypt-emails.ts
    // backfills them and only then drops `email` and enforces NOT NULL/UNIQUE.
    // The users search vector also stops indexing email (ciphertext can't be
    // tokenised); it is recreated here so DROP COLUMN email won't cascade it away.
    name: 'sec-email-at-rest',
    ddl: (s) => `
      ALTER TABLE "${s}".users
        ADD COLUMN IF NOT EXISTS email_enc  TEXT,
        ADD COLUMN IF NOT EXISTS email_hash CHAR(64);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_hash_unique
        ON "${s}".users(email_hash) WHERE email_hash IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_users_email_hash
        ON "${s}".users(email_hash) WHERE deleted_at IS NULL;

      -- OP71: failed_login_attempts was replaced by sign_in_events (migration 'sign_in_events'),
      -- so this runs only while the old table still exists.
      DO $$
      BEGIN
        IF to_regclass('"${s}".failed_login_attempts') IS NOT NULL THEN
          EXECUTE 'ALTER TABLE "${s}".failed_login_attempts ADD COLUMN IF NOT EXISTS email_hash CHAR(64)';
          EXECUTE 'CREATE INDEX IF NOT EXISTS idx_failed_logins_email_hash ON "${s}".failed_login_attempts(email_hash, attempted_at DESC)';
        END IF;
      END $$;

      CREATE OR REPLACE FUNCTION "${s}".update_user_search_vector() RETURNS trigger AS $fn$
      BEGIN
          NEW.search_vector :=
              setweight(to_tsvector('english', COALESCE(NEW.name, '')), 'A') ||
              setweight(to_tsvector('english', COALESCE(NEW.designation, '')), 'C') ||
              setweight(to_tsvector('english', COALESCE(NEW.employee_id, '')), 'D');
          RETURN NEW;
      END;
      $fn$ LANGUAGE plpgsql;
      DROP TRIGGER IF EXISTS trg_users_search_vector ON "${s}".users;
      CREATE TRIGGER trg_users_search_vector
        BEFORE INSERT OR UPDATE OF name, designation, employee_id
        ON "${s}".users
        FOR EACH ROW
        EXECUTE FUNCTION "${s}".update_user_search_vector();
    `,
  },
  {
    // TOTP second factor for admin login. The seed is AES-GCM encrypted (it has
    // to be readable to verify a code); recovery codes are stored as SHA-256
    // hashes only. totp_enabled_at being non-null is the "2FA is on" flag.
    name: 'sec-totp-two-factor',
    ddl: (s) => `
      ALTER TABLE "${s}".users
        ADD COLUMN IF NOT EXISTS totp_secret_enc     TEXT,
        ADD COLUMN IF NOT EXISTS totp_enabled_at     TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS totp_recovery_codes JSONB,
        ADD COLUMN IF NOT EXISTS totp_last_step      BIGINT;
    `,
  },
  {
    // BP-1.2 / DEC-23: one login per person. Links each tenant user to its
    // public.identities row (created by public migration 1720000000000) and
    // backfills existing data. Idempotent: only rows without identity_id move.
    // Same email in several tenants with different values → the tenant with
    // the most recent login wins (an identity without a password also takes one).
    // The old login columns on users are no longer read or written; they are
    // dropped by 'drop-old-login-columns' (BP-1.12).
    name: 'identity-link',
    ddl: (s) => `
      ALTER TABLE "${s}".users ADD COLUMN IF NOT EXISTS identity_id UUID;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_identity_id
        ON "${s}".users(identity_id) WHERE identity_id IS NOT NULL;

      -- BP-1.12: the old login columns are dropped later; once they are gone this
      -- copy has nothing to read, so it only runs while they still exist.
      DO $bp12$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = '${s}' AND table_name = 'users' AND column_name = 'password_hash') THEN
        INSERT INTO public.identities AS i
          (email_hash, email_enc, password_hash, totp_secret_enc, totp_enabled_at,
           totp_recovery_codes, totp_last_step, last_login_at)
        SELECT u.email_hash, u.email_enc, u.password_hash, u.totp_secret_enc, u.totp_enabled_at,
               u.totp_recovery_codes, u.totp_last_step, u.last_login_at
          FROM "${s}".users u
         WHERE u.identity_id IS NULL AND u.deleted_at IS NULL AND u.email_hash IS NOT NULL
        ON CONFLICT (email_hash) DO UPDATE SET
          password_hash       = EXCLUDED.password_hash,
          totp_secret_enc     = EXCLUDED.totp_secret_enc,
          totp_enabled_at     = EXCLUDED.totp_enabled_at,
          totp_recovery_codes = EXCLUDED.totp_recovery_codes,
          totp_last_step      = EXCLUDED.totp_last_step,
          last_login_at       = EXCLUDED.last_login_at,
          updated_at          = now()
        WHERE COALESCE(EXCLUDED.last_login_at, '-infinity') > COALESCE(i.last_login_at, '-infinity')
           OR (i.password_hash IS NULL AND EXCLUDED.password_hash IS NOT NULL);

        INSERT INTO public.identity_logins (identity_id, provider, subject)
        SELECT i.id, 'google', u.google_id
          FROM "${s}".users u
          JOIN public.identities i ON i.email_hash = u.email_hash
         WHERE u.identity_id IS NULL AND u.deleted_at IS NULL AND u.google_id IS NOT NULL
        ON CONFLICT DO NOTHING;

        UPDATE "${s}".users u SET identity_id = i.id
          FROM public.identities i
         WHERE i.email_hash = u.email_hash AND u.identity_id IS NULL AND u.deleted_at IS NULL;
        END IF;
      END $bp12$;

      UPDATE public.user_directory d SET identity_id = u.identity_id
        FROM "${s}".users u
       WHERE d.tenant_user_id = u.id AND u.identity_id IS NOT NULL AND d.identity_id IS NULL;
    `,
  },
  {
    // BP-1.5 / DEC-24: per-workspace "Require 2FA for admins". When on, people
    // with an admin role and no 2FA are blocked from admin endpoints until they
    // enrol. Off by default.
    name: 'require-admin-2fa',
    ddl: (s) => `
      ALTER TABLE "${s}".tenant_settings
        ADD COLUMN IF NOT EXISTS require_admin_2fa BOOLEAN NOT NULL DEFAULT FALSE;
    `,
  },
  {
    // BP-1.3 (admin-set passwords):
    // - auth_method: how the session was signed in ('password' | 'google').
    //   "Must change password" is not asked after a Google sign-in (DEC-21,
    //   Q3 b). NULL on older sessions = treated as password.
    // - revoked_reason gains 'password_set_by_admin'.
    name: 'admin-set-password-sessions',
    ddl: (s) => `
      ALTER TABLE "${s}".sessions ADD COLUMN IF NOT EXISTS auth_method VARCHAR(20);
      ALTER TABLE "${s}".sessions DROP CONSTRAINT IF EXISTS sessions_revoked_reason_check;
      ALTER TABLE "${s}".sessions ADD CONSTRAINT sessions_revoked_reason_check
        CHECK (revoked_reason IN (${SESSION_REVOKED_REASONS}));
    `,
  },
  {
    // BP-1.4 (session length by role, DEC-22):
    // - persistent: "Keep me signed in" ticked (cookies with an end date) or not
    //   (browser-session cookies + 12 h without use on the server).
    // - previous_refresh_hash / rotated_at: the token just replaced still renews
    //   for 60 s (two tabs); used later it means stolen and ends the session.
    // - revoked_reason gains 'refresh_reuse'.
    name: 'session-length-by-role',
    ddl: (s) => `
      ALTER TABLE "${s}".sessions ADD COLUMN IF NOT EXISTS persistent BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE "${s}".sessions ADD COLUMN IF NOT EXISTS previous_refresh_hash VARCHAR(255);
      ALTER TABLE "${s}".sessions ADD COLUMN IF NOT EXISTS rotated_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS idx_sessions_previous_refresh_hash
        ON "${s}".sessions(previous_refresh_hash) WHERE previous_refresh_hash IS NOT NULL;
      ALTER TABLE "${s}".sessions DROP CONSTRAINT IF EXISTS sessions_revoked_reason_check;
      ALTER TABLE "${s}".sessions ADD CONSTRAINT sessions_revoked_reason_check
        CHECK (revoked_reason IN (${SESSION_REVOKED_REASONS}));
    `,
  },
  {
    // BP-1.12 (BP-1.2 step C, DEC-23): logins live in public.identities. Every
    // non-deleted member must be linked to one (stops with an error otherwise;
    // nothing is guessed), then the old per-workspace login columns are dropped.
    // Soft-deleted rows were never linked in BP-1.2, so they are allowed to stay unlinked.
    name: 'drop-old-login-columns',
    ddl: (s) => `
      DO $bp12$
      DECLARE missing int;
      BEGIN
        SELECT count(*) INTO missing FROM "${s}".users WHERE identity_id IS NULL AND deleted_at IS NULL;
        IF missing > 0 THEN
          RAISE EXCEPTION 'BP-1.12: % member(s) in ${s} have no login (identity_id); fix before dropping old columns', missing;
        END IF;
      END $bp12$;
      ALTER TABLE "${s}".users DROP CONSTRAINT IF EXISTS users_identity_required;
      ALTER TABLE "${s}".users ADD CONSTRAINT users_identity_required
        CHECK (identity_id IS NOT NULL OR deleted_at IS NOT NULL);
      DROP INDEX IF EXISTS "${s}".idx_users_google_id;
      DROP INDEX IF EXISTS "${s}".idx_users_locked_until;
      ALTER TABLE "${s}".users
        DROP COLUMN IF EXISTS password_hash,
        DROP COLUMN IF EXISTS google_id,
        DROP COLUMN IF EXISTS totp_secret_enc,
        DROP COLUMN IF EXISTS totp_enabled_at,
        DROP COLUMN IF EXISTS totp_recovery_codes,
        DROP COLUMN IF EXISTS totp_last_step,
        DROP COLUMN IF EXISTS failed_login_count,
        DROP COLUMN IF EXISTS last_failed_login_at,
        DROP COLUMN IF EXISTS locked_until,
        DROP COLUMN IF EXISTS lock_reason;
    `,
  },
  {
    // SEC40: server time of the last position save, so watched time can be checked
    // against real time instead of only what the browser reports.
    name: 'lesson_progress_saved_at',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_progress ADD COLUMN IF NOT EXISTS progress_saved_at TIMESTAMPTZ;
    `,
  },
  {
    // SEC43: one Bunny library holds every workspace's videos, so finalize accepts only
    // a video this workspace's own upload ticket created for that lesson. Unused rows
    // also show uploads that were started and never finished.
    name: 'video_upload_tickets',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".video_upload_tickets (
        bunny_video_id VARCHAR(64) PRIMARY KEY,
        lesson_id      UUID NOT NULL REFERENCES "${s}".lessons(id) ON DELETE CASCADE,
        issued_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
        used_at        TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_video_upload_tickets_lesson ON "${s}".video_upload_tickets(lesson_id);
    `,
  },
  {
    // SEC62 (DEC-79): a browser-uploaded video's size first comes from the browser; it is
    // replaced by the original file's real size from Bunny once Bunny has measured it.
    // NULL = not confirmed yet (a regular job keeps asking; older videos included).
    name: 'lesson_video_size_confirmed_at',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_video ADD COLUMN IF NOT EXISTS size_confirmed_at TIMESTAMPTZ;
    `,
  },
  {
    // Found with LF6: SEC49 IDs are CERT-{PREFIX}-{YEAR}-{8 chars}, 25 characters with a
    // 6-letter prefix, but the M4 column held 24, so those workspaces got no certificate
    // (an error swallowed silently). Same length as certificate_id_text.
    name: 'certificate_id_length',
    ddl: (s) => `
      ALTER TABLE "${s}".certificates ALTER COLUMN certificate_id TYPE VARCHAR(40);
    `,
  },
  {
    // LF6 (DEC-69): one row per completed enrolment that should get a certificate, so a
    // certificate that could not be issued is never lost. `waiting` = the admin can fix it
    // (no signatory); `failed` = our side (render, storage, missing template). Both are
    // retried when the admin fixes the cause and by the daily job; alerted_at = the team
    // was told about a row still failing after 3 days.
    name: 'certificate_requests',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".certificate_requests (
        enrolment_id     UUID PRIMARY KEY REFERENCES "${s}".enrolments(id) ON DELETE CASCADE,
        user_id          UUID NOT NULL,
        course_id        UUID NOT NULL,
        status           VARCHAR(10) NOT NULL,
        reason           VARCHAR(20),
        last_error       TEXT,
        tries            INTEGER NOT NULL DEFAULT 0,
        first_waiting_at TIMESTAMPTZ,
        last_tried_at    TIMESTAMPTZ,
        issued_at        TIMESTAMPTZ,
        certificate_id   UUID,
        alerted_at       TIMESTAMPTZ,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT chk_cert_request_status_${s} CHECK (status IN ('issued','waiting','failed')),
        CONSTRAINT chk_cert_request_reason_${s} CHECK (reason IS NULL OR reason IN ('no_signatory','no_template','error'))
      );
      CREATE INDEX IF NOT EXISTS idx_cert_requests_open ON "${s}".certificate_requests(status) WHERE status <> 'issued';
    `,
  },
  {
    // LF17: "Send reminder" on an enrolment; one reminder per enrolment per 24 hours.
    name: 'enrolment_last_reminded',
    ddl: (s) => `
      ALTER TABLE "${s}".enrolments
        ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS last_reminded_by UUID;
    `,
  },
  {
    // LF22 (user 2026-11-06, 1a + 2b): recount storage so text lessons, the full description and
    // inline images count too (same rules as course-storage.ts). Safe to run again: it only recomputes.
    name: 'storage_count_everything',
    ddl: (s) => `
      UPDATE "${s}".lessons l SET storage_bytes = COALESCE(octet_length(t.content_html), 0)
        FROM "${s}".lesson_text t WHERE t.lesson_id = l.id AND l.content_type = 'text';
      UPDATE "${s}".modules md SET storage_bytes =
        (SELECT COALESCE(SUM(l.storage_bytes), 0) FROM "${s}".lessons l WHERE l.module_id = md.id AND l.deleted_at IS NULL);
      UPDATE "${s}".courses c SET storage_bytes =
        (SELECT COALESCE(SUM(md.storage_bytes), 0) FROM "${s}".modules md WHERE md.course_id = c.id AND md.deleted_at IS NULL)
        + COALESCE(octet_length(c.full_description), 0)
        + CASE WHEN c.cover_image_url LIKE 'data:%' THEN octet_length(c.cover_image_url) ELSE 0 END
        + CASE WHEN c.thumbnail_url LIKE 'data:%' THEN octet_length(c.thumbnail_url) ELSE 0 END
        + CASE WHEN c.signatory_image_url_override LIKE 'data:%' THEN octet_length(c.signatory_image_url_override) ELSE 0 END;
    `,
  },
  {
    // LF40: images uploaded into text lessons. One row per stored file, so the text can keep
    // only its own lesson's images, and each image counts in workspace storage (LF22).
    name: 'lesson_text_images',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".lesson_text_images (
        id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        lesson_id       UUID NOT NULL REFERENCES "${s}".lessons(id) ON DELETE CASCADE,
        storage_key     VARCHAR(500) NOT NULL UNIQUE,
        file_size_bytes BIGINT NOT NULL DEFAULT 0,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_lesson_text_images_lesson ON "${s}".lesson_text_images(lesson_id);
    `,
  },
  {
    // LF35: admins delete a course. Who deleted it (shown in the Deleted list; kept on the row,
    // not read from the audit log, which is archived over time) and when the nightly retention
    // job finished removing its Storage files after the retention days.
    name: 'course_delete_by_and_files_purged',
    ddl: (s) => `
      ALTER TABLE "${s}".courses
        ADD COLUMN IF NOT EXISTS deleted_by UUID,
        ADD COLUMN IF NOT EXISTS files_purged_at TIMESTAMPTZ;
    `,
  },
  {
    // LF69: a deleted department is hidden, not erased, so past enrolments keep its name.
    // The name stays unique among active departments only, so it can be used again.
    name: 'department_soft_delete',
    ddl: (s) => `
      ALTER TABLE "${s}".departments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
      ALTER TABLE "${s}".departments DROP CONSTRAINT IF EXISTS departments_name_key;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_name_active ON "${s}".departments (name) WHERE deleted_at IS NULL;
    `,
  },
  {
    // LF71: the real Bunny encode status. processing_since = when the current video started
    // processing (the safety job alerts after 2 hours), status_event_at = time of the newest
    // Bunny event applied (older events are ignored), stuck_alert_sent_at = the one alert.
    // Existing upload tickets are copied to public.bunny_video_lessons for the webhook.
    name: 'lesson_video_real_status',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_video
        ADD COLUMN IF NOT EXISTS processing_since TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS status_event_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS stuck_alert_sent_at TIMESTAMPTZ;
      INSERT INTO public.bunny_video_lessons (bunny_video_id, schema_name, lesson_id)
        SELECT bunny_video_id, '${s}', lesson_id FROM "${s}".video_upload_tickets
        ON CONFLICT (bunny_video_id) DO NOTHING;
    `,
  },
  {
    // OP72: everything Bunny stores for a video (original + every encoded copy), saved once
    // encoding has finished, for our own cost checks. Never shown to customers; their plan
    // counts the original only (DEC-79). NULL = not known yet (the size job fills it).
    name: 'lesson_video_bunny_total_bytes',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_video ADD COLUMN IF NOT EXISTS bunny_total_bytes BIGINT;
    `,
  },
  {
    // OP79 (DEC-182): unused_since = when a save left this picture out of the lesson's text
    // (NULL = in the text, or uploaded and not saved yet); it then stops counting towards
    // storage and is removed from Bunny after 7 days. files_queued_at = when a deleted
    // lesson's files went to the clean-up queue (after the retention days); it can no longer
    // be restored after that.
    name: 'deleted_and_replaced_content',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_text_images ADD COLUMN IF NOT EXISTS unused_since TIMESTAMPTZ;
      ALTER TABLE "${s}".lessons ADD COLUMN IF NOT EXISTS files_queued_at TIMESTAMPTZ;
    `,
  },
  {
    // OP71 (DEC-186): the audit log gets two tabs with separate stores.
    //   sign_in_events            — every sign-in and account security event ("Sign-in activity" tab),
    //                               kept 1 year; replaces failed_login_attempts (write-only before:
    //                               the lockout uses identities.failed_login_count, the captcha its own
    //                               counters), whose rows are copied in and the table dropped.
    //   audit_logs.actor_role     — the person's role when they made the change (roles change later).
    //   audit_logs.course_id      — the course a change belongs to, so an instructor sees only rows of
    //                               courses they own or co-teach.
    name: 'sign_in_events',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".sign_in_events (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        occurred_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        user_id       UUID REFERENCES "${s}".users(id) ON DELETE SET NULL,
        email_masked  VARCHAR(255),
        email_hash    CHAR(64),
        event         VARCHAR(40) NOT NULL,
        result        VARCHAR(10) NOT NULL CHECK (result IN ('success','failed')),
        reason        VARCHAR(40),
        method        VARCHAR(20),
        source        VARCHAR(20),
        attempt_no    INT,
        session_id    UUID,
        ip_address    INET,
        user_agent    TEXT,
        details       JSONB
      );
      CREATE INDEX IF NOT EXISTS idx_sign_in_events_time   ON "${s}".sign_in_events(occurred_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sign_in_events_user   ON "${s}".sign_in_events(user_id, occurred_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sign_in_events_email  ON "${s}".sign_in_events(email_hash, occurred_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sign_in_events_ip     ON "${s}".sign_in_events(ip_address, occurred_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sign_in_events_failed ON "${s}".sign_in_events(occurred_at DESC) WHERE result = 'failed';

      DO $$
      BEGIN
        IF to_regclass('"${s}".failed_login_attempts') IS NOT NULL THEN
          EXECUTE 'INSERT INTO "${s}".sign_in_events
                     (id, occurred_at, user_id, email_masked, email_hash, event, result, reason, method, source, ip_address, user_agent)
                   SELECT id, attempted_at, user_id, email, email_hash, ''sign_in'', ''failed'', reason, ''password'', ''workspace'', ip_address, user_agent
                   FROM "${s}".failed_login_attempts
                   ON CONFLICT (id) DO NOTHING';
          EXECUTE 'DROP TABLE "${s}".failed_login_attempts';
        END IF;
      END $$;

      ALTER TABLE "${s}".audit_logs
        ADD COLUMN IF NOT EXISTS actor_role VARCHAR(30),
        ADD COLUMN IF NOT EXISTS course_id  UUID;
      CREATE INDEX IF NOT EXISTS idx_audit_logs_course
        ON "${s}".audit_logs(course_id, created_at DESC) WHERE course_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_audit_logs_category
        ON "${s}".audit_logs(category, created_at DESC);
    `,
  },
  {
    // SEC69 (batch 33): what a learner whose enrolment is cancelled or expired can still open,
    // per course: completed lessons only (default), all lessons read-only, or none.
    name: 'sec69-course-closed-access',
    ddl: (s) => `
      ALTER TABLE "${s}".courses ADD COLUMN IF NOT EXISTS closed_access VARCHAR(20) NOT NULL DEFAULT 'completed_only'
        CHECK (closed_access IN ('completed_only','all','none'));
    `,
  },
  {
    // OP152 (batch 40): partial credit earns part points (1.5), so an attempt's earned points need
    // decimals like quiz_attempt_answers.points_earned. Widening only; runs once per workspace.
    name: 'op152-quiz-attempt-earned-points-decimal',
    ddl: (s) => `
      DO $$ BEGIN
        IF (SELECT data_type FROM information_schema.columns
            WHERE table_schema = '${s}' AND table_name = 'quiz_attempts' AND column_name = 'earned_points') = 'integer' THEN
          ALTER TABLE "${s}".quiz_attempts ALTER COLUMN earned_points TYPE DECIMAL(8,2);
        END IF;
      END $$;
    `,
  },
  {
    // OP160 (batch 40, user 1a): per quiz, may a learner who passed take it again to improve? Off by default.
    name: 'op160-quiz-allow-retake-after-pass',
    ddl: (s) => `
      ALTER TABLE "${s}".quizzes ADD COLUMN IF NOT EXISTS allow_retake_after_pass BOOLEAN NOT NULL DEFAULT false;
    `,
  },
  {
    // OP160 (batch 40, user 3a): "Give one more attempt". One row = one extra attempt for that
    // enrolment; a grant after the last attempt also lifts the cooldown.
    name: 'op160-quiz-attempt-grants',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".quiz_attempt_grants (
        id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        quiz_id      UUID NOT NULL REFERENCES "${s}".quizzes(id) ON DELETE CASCADE,
        enrolment_id UUID NOT NULL REFERENCES "${s}".enrolments(id) ON DELETE CASCADE,
        granted_by   UUID REFERENCES "${s}".users(id),
        granted_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_quiz_attempt_grants_enrolment
        ON "${s}".quiz_attempt_grants(enrolment_id, quiz_id);
    `,
  },
  {
    // OP160 (batch 40, user 2b): workspace Quiz defaults, copied into each new quiz. NULL = built-in.
    name: 'op160-tenant-quiz-defaults',
    ddl: (s) => `
      ALTER TABLE "${s}".tenant_settings ADD COLUMN IF NOT EXISTS quiz_defaults JSONB;
    `,
  },
  {
    // OP157 (batch 40, user 3a): a department's people are counted live (everyone not
    // deactivated). The stored counter drifted, so it is removed.
    name: 'op157-drop-department-user-count',
    ddl: (s) => `
      ALTER TABLE "${s}".departments DROP COLUMN IF EXISTS user_count;
    `,
  },
  {
    // OP159 (batch 40, user 2a): assigning skips people whose earlier enrolment ended
    // (finished, cancelled, expired); the intent row records it as skipped_ended.
    name: 'op159-intent-skipped-ended',
    ddl: (s) => `
      ALTER TABLE "${s}".enrolment_intents DROP CONSTRAINT IF EXISTS enrolment_intents_resolution_check;
      ALTER TABLE "${s}".enrolment_intents ADD CONSTRAINT enrolment_intents_resolution_check
        CHECK (resolution IN ('created','updated_due_date','skipped_duplicate','skipped_unenrolled_user','skipped_ended'));
    `,
  },
  {
    // OP164 to OP167 (batch 2, DEC-218 Q2+Q3): one Completion switch per lesson. Off =
    // complete_on_open: the lesson is completed when the learner opens it, with no rule.
    // On (the default) = the type's own rule. Replaces the lesson "Completion mode"
    // (completion_criteria, saved but never used) and the Text "auto-complete on scroll"
    // flag (Text On now always completes by itself at the end). Lessons already in a
    // published course keep the On rule (no old customers before Phase 1.5).
    name: 'op164-lesson-complete-on-open',
    ddl: (s) => `
      ALTER TABLE "${s}".lessons ADD COLUMN IF NOT EXISTS complete_on_open BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE "${s}".lessons DROP COLUMN IF EXISTS completion_criteria;
      ALTER TABLE "${s}".lesson_text DROP COLUMN IF EXISTS auto_complete_on_scroll;
    `,
  },
  {
    // OP180 (batch 4): a gallery counts the images the learner really opened, by image id, so a
    // jump to the last image no longer passes and a reordered or deleted image keeps the count
    // honest. gallery_max_seen stays, unused for the rule (no old customers before Phase 1.5).
    name: 'op180-gallery-seen-image-ids',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_progress ADD COLUMN IF NOT EXISTS gallery_seen_image_ids UUID[] NOT NULL DEFAULT '{}';
    `,
  },
  {
    // OP182 (batch 4, DEC-222 answer 2a): YouTube is counted like video, in seconds really played,
    // against the length the admin's editor read (lesson_youtube.cached_duration_sec).
    name: 'op182-youtube-max-seen-seconds',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_progress ADD COLUMN IF NOT EXISTS youtube_max_seen_seconds INT;
    `,
  },
  {
    // OP185 (batch 6, user 2026-12-05: drop now): course fields nothing uses. certificate_trigger
    // (OP175: the switch is issues_certificate), course_start_date and course_cadence_days (removed
    // drip options), completion_quiz_id and certificate_quiz_id (OP155: no course or certificate
    // quiz), with their two quiz links. Re-add SQL for a rollback is in the batch 6 notes.
    name: 'op185-drop-unused-course-fields',
    ddl: (s) => `
      ALTER TABLE "${s}".courses
        DROP CONSTRAINT IF EXISTS fk_courses_completion_quiz,
        DROP CONSTRAINT IF EXISTS fk_courses_certificate_quiz,
        DROP COLUMN IF EXISTS course_start_date,
        DROP COLUMN IF EXISTS course_cadence_days,
        DROP COLUMN IF EXISTS completion_quiz_id,
        DROP COLUMN IF EXISTS certificate_trigger,
        DROP COLUMN IF EXISTS certificate_quiz_id;
    `,
  },
  {
    // OP174, OP173 (DEC-218 Q6, Q7; batch 7 answer a): the workspace time zone is the existing
    // tenant_settings.timezone_display. timezone_set_at stays empty until the first workspace admin
    // signs in (their browser's zone is saved then) or an admin saves the setting; until then the
    // default (Asia/Kolkata) is used. A fixed unlock date becomes a calendar day (unlock_date) that
    // opens at 12:00 AM in the workspace zone, so a later zone change keeps the same day. Old
    // values (midnight of the admin's browser) are read as a day in the workspace zone.
    // Re-add if ever needed: ALTER TABLE <schema>.modules|lessons ADD COLUMN unlock_absolute_at TIMESTAMPTZ;
    // UPDATE ... SET unlock_absolute_at = (unlock_date::timestamp AT TIME ZONE <zone>).
    name: 'op174-workspace-time-zone-and-unlock-day',
    ddl: (s) => `
      ALTER TABLE "${s}".tenant_settings ADD COLUMN IF NOT EXISTS timezone_set_at TIMESTAMPTZ;
      ALTER TABLE "${s}".modules ADD COLUMN IF NOT EXISTS unlock_date DATE;
      ALTER TABLE "${s}".lessons ADD COLUMN IF NOT EXISTS unlock_date DATE;
      DO $op174$
      DECLARE
        tz text := COALESCE((SELECT timezone_display FROM "${s}".tenant_settings LIMIT 1), 'Asia/Kolkata');
        t text;
      BEGIN
        FOREACH t IN ARRAY ARRAY['modules', 'lessons'] LOOP
          IF EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = '${s}' AND table_name = t AND column_name = 'unlock_absolute_at') THEN
            EXECUTE format(
              'UPDATE %I.%I SET unlock_date = (unlock_absolute_at AT TIME ZONE %L)::date
                WHERE unlock_absolute_at IS NOT NULL AND unlock_date IS NULL', '${s}', t, tz);
          END IF;
        END LOOP;
      END
      $op174$;
      ALTER TABLE "${s}".modules DROP COLUMN IF EXISTS unlock_absolute_at;
      ALTER TABLE "${s}".lessons DROP COLUMN IF EXISTS unlock_absolute_at;
    `,
  },
  {
    // OP184 (batch 9, user 2026-12-06): the Link button's default label is "Open resource", the same
    // in the database, the API and the admin editor. Only the column default changes; saved rows stay.
    name: 'op184-link-button-default',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_external_link ALTER COLUMN button_label SET DEFAULT 'Open resource';
    `,
  },
  {
    // OP238 (user 2026-12-06: carry unused time forward, at most 120 s): video, audio and YouTube
    // listening time a save may count but did not use stays for the next save, so a save that
    // reaches the server late, then one on time, still count in full at 2x.
    name: 'op238-lesson-play-allowance',
    ddl: (s) => `
      ALTER TABLE "${s}".lesson_progress ADD COLUMN IF NOT EXISTS play_allowance_seconds DOUBLE PRECISION NOT NULL DEFAULT 0;
    `,
  },
  {
    // SW20 (user 2026-12-26): the company's own list of designations. The column names follow the
    // list the company gave (name, GShortcode, DGName, Hierarchy) and the ids are the company's
    // ids, so the id is not made here. The list (designations-seed.ts) goes in once, when the table
    // is empty: this entry runs again on every deploy, and a row changed or taken out later must
    // stay as it is.
    name: 'sw20-designations',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".designations (
        id          INTEGER PRIMARY KEY,
        name        VARCHAR(120) NOT NULL,
        g_shortcode VARCHAR(40),
        dg_name     VARCHAR(160) NOT NULL,
        hierarchy   NUMERIC NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      INSERT INTO "${s}".designations (id, name, g_shortcode, dg_name, hierarchy)
      SELECT v.id, v.name, v.g_shortcode, v.dg_name, v.hierarchy
      FROM (VALUES
${designationValuesSql(BPCO_DESIGNATIONS)}
      ) AS v(id, name, g_shortcode, dg_name, hierarchy)
      WHERE NOT EXISTS (SELECT 1 FROM "${s}".designations);
    `,
  },
  {
    // SW24 (user 2026-12-26): who a course is for. The admin ticks designations (the company's
    // list, SW20) and genders in the course settings. No row and an empty list mean everyone.
    //   course_designations       one row per ticked designation; goes with the course or the designation
    //   courses.audience_genders  the ticked genders: 'male', 'female'
    name: 'sw24-course-audience',
    ddl: (s) => `
      ALTER TABLE "${s}".courses ADD COLUMN IF NOT EXISTS audience_genders VARCHAR(10)[] NOT NULL DEFAULT '{}';
      ALTER TABLE "${s}".courses DROP CONSTRAINT IF EXISTS courses_audience_genders_check;
      ALTER TABLE "${s}".courses ADD CONSTRAINT courses_audience_genders_check
        CHECK (audience_genders <@ ARRAY['male','female']::varchar[]);
      CREATE TABLE IF NOT EXISTS "${s}".course_designations (
        course_id      UUID NOT NULL REFERENCES "${s}".courses(id) ON DELETE CASCADE,
        designation_id INTEGER NOT NULL REFERENCES "${s}".designations(id) ON DELETE CASCADE,
        created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (course_id, designation_id)
      );
      CREATE INDEX IF NOT EXISTS idx_course_designations_designation
        ON "${s}".course_designations(designation_id);
    `,
  },
  {
    // SW30 (user 2026-12-28): the company's own tree of places, each with its type. The ids are the
    // company's ids. Filled by the command places:import (places-import.ts), not here: the list is
    // the company's data and is not in this repo.
    name: 'sw30-place-master',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".place_master (
        id           INTEGER PRIMARY KEY,
        type         VARCHAR(20) NOT NULL CHECK (type IN ('department','region','zone','xetra','mandal')),
        kind         VARCHAR(40) NOT NULL,
        name         VARCHAR(160) NOT NULL,
        name_g       VARCHAR(160),
        wing         VARCHAR(10) NOT NULL CHECK (wing IN ('male','female')),
        parent_id    INTEGER REFERENCES "${s}".place_master(id),
        lft          INTEGER NOT NULL,
        rgt          INTEGER NOT NULL,
        is_pr_mandal BOOLEAN NOT NULL DEFAULT false,
        reg_no       VARCHAR(40),
        print_order  NUMERIC,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_place_master_parent ON "${s}".place_master(parent_id);
      CREATE INDEX IF NOT EXISTS idx_place_master_type   ON "${s}".place_master(type);
      CREATE INDEX IF NOT EXISTS idx_place_master_lft    ON "${s}".place_master(lft);
    `,
  },
  {
    // SW31 (user 2026-12-28): the company's people. Filled by the command karyakars:import.
    //   users.name_g             the name in Gujarati
    //   users.gender             'male', 'female'; empty = not known
    //   users.company_person_id  the company's inner id (the number people know is employee_id)
    //   user_places              every place and designation of a person; users.designation shows the highest one
    name: 'sw31-karyakars',
    ddl: (s) => `
      ALTER TABLE "${s}".users ADD COLUMN IF NOT EXISTS name_g VARCHAR(255);
      ALTER TABLE "${s}".users ADD COLUMN IF NOT EXISTS gender VARCHAR(10);
      ALTER TABLE "${s}".users ADD COLUMN IF NOT EXISTS company_person_id INTEGER;
      ALTER TABLE "${s}".users DROP CONSTRAINT IF EXISTS users_gender_check;
      ALTER TABLE "${s}".users ADD CONSTRAINT users_gender_check CHECK (gender IN ('male','female'));
      CREATE UNIQUE INDEX IF NOT EXISTS uq_users_company_person ON "${s}".users(company_person_id);
      CREATE INDEX IF NOT EXISTS idx_users_employee_number ON "${s}".users((btrim(employee_id)));
      CREATE TABLE IF NOT EXISTS "${s}".user_places (
        user_id        UUID NOT NULL REFERENCES "${s}".users(id) ON DELETE CASCADE,
        place_id       INTEGER NOT NULL REFERENCES "${s}".place_master(id),
        designation_id INTEGER NOT NULL REFERENCES "${s}".designations(id),
        created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, place_id, designation_id)
      );
      CREATE INDEX IF NOT EXISTS idx_user_places_place       ON "${s}".user_places(place_id);
      CREATE INDEX IF NOT EXISTS idx_user_places_designation ON "${s}".user_places(designation_id);
    `,
  },
  {
    // SW61 (user 2026-12-29): a tick on a designation gives the course to everybody with it.
    // Those enrolments have their own source, so they can follow the ticks later.
    name: 'sw61-audience-enrolments',
    ddl: (s) => `
      ALTER TABLE "${s}".enrolments DROP CONSTRAINT IF EXISTS enrolments_source_type_check;
      ALTER TABLE "${s}".enrolments ADD CONSTRAINT enrolments_source_type_check
        CHECK (source_type IN ('individual','department','cohort','self','auto_renew','manager','audience'));
    `,
  },
];

// Public-schema (cross-tenant) M6 additions. Run once before the tenant loop.
export const PUBLIC_MIGRATIONS: Array<{ name: string; ddl: string }> = [
  {
    name: 'm6-public-certificates',
    ddl: `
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
    `,
  },
  {
    // Email at rest for the cross-tenant directory — mirrors the tenant change.
    // Backfilled + finalised by scripts/encrypt-emails.ts.
    name: 'sec-email-at-rest-directory',
    ddl: `
      ALTER TABLE public.user_directory
        ADD COLUMN IF NOT EXISTS email_enc  TEXT,
        ADD COLUMN IF NOT EXISTS email_hash CHAR(64);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_user_directory_hash_tenant
        ON public.user_directory(email_hash, tenant_id) WHERE email_hash IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_user_directory_email_hash
        ON public.user_directory(email_hash) WHERE status = 'active';
    `,
  },
  {
    // OP71 (DEC-186): failed sign-ins at app.elevityhub.com for an email that is in no workspace.
    // A known email gets a row in each of its workspaces' sign_in_events instead. Super admin
    // only; kept 1 year. Same columns as sign_in_events where they apply.
    name: 'platform-sign-in-events',
    ddl: `
      CREATE TABLE IF NOT EXISTS public.platform_sign_in_events (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        occurred_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        email_masked  VARCHAR(255),
        email_hash    CHAR(64),
        event         VARCHAR(40) NOT NULL,
        result        VARCHAR(10) NOT NULL CHECK (result IN ('success','failed')),
        reason        VARCHAR(40),
        method        VARCHAR(20),
        source        VARCHAR(20),
        ip_address    INET,
        user_agent    TEXT,
        details       JSONB
      );
      CREATE INDEX IF NOT EXISTS idx_platform_sign_in_time  ON public.platform_sign_in_events(occurred_at DESC);
      CREATE INDEX IF NOT EXISTS idx_platform_sign_in_email ON public.platform_sign_in_events(email_hash, occurred_at DESC);
      CREATE INDEX IF NOT EXISTS idx_platform_sign_in_ip    ON public.platform_sign_in_events(ip_address, occurred_at DESC);
    `,
  },
];

/** Applies every tenant migration, in order, to one tenant schema. */
export async function applyTenantMigrations(runner: SqlRunner, schema: string): Promise<void> {
  for (const mig of TENANT_MIGRATIONS) {
    await runner.query(mig.ddl(schema));
  }
}

/**
 * Certificate ID prefix for a tenant: first 6 chars of the subdomain, letters
 * and digits only, upper-cased. Same rule as the m6-public-certificates backfill.
 */
export const CERTIFICATE_PREFIX_SQL =
  "UPPER(REGEXP_REPLACE(SUBSTRING(subdomain FROM 1 FOR 6), '[^A-Za-z0-9]', '', 'g'))";
