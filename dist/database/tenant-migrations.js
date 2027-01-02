"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CERTIFICATE_PREFIX_SQL = exports.PUBLIC_MIGRATIONS = exports.TENANT_MIGRATIONS = exports.SESSION_REVOKED_REASONS = void 0;
exports.applyTenantMigrations = applyTenantMigrations;
const designations_seed_1 = require("./designations-seed");
exports.SESSION_REVOKED_REASONS = [
    'user_logout', 'evicted_oldest', 'user_revoked', 'admin_revoked', 'expired', 'suspended',
    'email_changed', 'user_deactivated', 'password_changed_self', 'password_set_by_admin', 'refresh_reuse',
].map((r) => `'${r}'`).join(',');
exports.TENANT_MIGRATIONS = [
    {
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
        name: 'm2-sessions-revoked-reason-widen',
        ddl: (s) => `
      ALTER TABLE "${s}".sessions DROP CONSTRAINT IF EXISTS sessions_revoked_reason_check;
      ALTER TABLE "${s}".sessions ADD CONSTRAINT sessions_revoked_reason_check
        CHECK (revoked_reason IN (${exports.SESSION_REVOKED_REASONS}));
    `,
    },
    {
        name: 'm3-courses-full-description-plain',
        ddl: (s) => `
      ALTER TABLE "${s}".courses ADD COLUMN IF NOT EXISTS full_description_plain TEXT;
    `,
    },
    {
        name: 'm3-lesson-video-provider-local',
        ddl: (s) => `
      ALTER TABLE "${s}".lesson_video DROP CONSTRAINT IF EXISTS lesson_video_video_provider_check;
      ALTER TABLE "${s}".lesson_video ADD CONSTRAINT lesson_video_video_provider_check
        CHECK (video_provider IN ('bunny','aws','vimeo','mux','cloudflare','local'));
    `,
    },
    {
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
        name: 'm4-quiz-cached-stats',
        ddl: (s) => `
      ALTER TABLE "${s}".quizzes
        ADD COLUMN IF NOT EXISTS cached_most_missed_question_id UUID
          REFERENCES "${s}".quiz_questions(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS cached_stats_last_recomputed_at TIMESTAMPTZ;
    `,
    },
    {
        name: 'm4-lesson-progress-fields',
        ddl: (s) => `
      ALTER TABLE "${s}".lesson_progress
        ADD COLUMN IF NOT EXISTS completion_method VARCHAR(20),
        ADD COLUMN IF NOT EXISTS external_link_opened_at TIMESTAMPTZ;
    `,
    },
    {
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
        name: 'lesson-delete-with-progress-setting',
        ddl: (s) => `
      ALTER TABLE "${s}".tenant_settings
        ADD COLUMN IF NOT EXISTS allow_lesson_delete_with_progress BOOLEAN NOT NULL DEFAULT false;
    `,
    },
    {
        name: 'tenant-branding-logo',
        ddl: (s) => `
      ALTER TABLE "${s}".tenant_settings
        ADD COLUMN IF NOT EXISTS logo_storage_key TEXT;
    `,
    },
    {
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
        name: 'require-admin-2fa',
        ddl: (s) => `
      ALTER TABLE "${s}".tenant_settings
        ADD COLUMN IF NOT EXISTS require_admin_2fa BOOLEAN NOT NULL DEFAULT FALSE;
    `,
    },
    {
        name: 'admin-set-password-sessions',
        ddl: (s) => `
      ALTER TABLE "${s}".sessions ADD COLUMN IF NOT EXISTS auth_method VARCHAR(20);
      ALTER TABLE "${s}".sessions DROP CONSTRAINT IF EXISTS sessions_revoked_reason_check;
      ALTER TABLE "${s}".sessions ADD CONSTRAINT sessions_revoked_reason_check
        CHECK (revoked_reason IN (${exports.SESSION_REVOKED_REASONS}));
    `,
    },
    {
        name: 'session-length-by-role',
        ddl: (s) => `
      ALTER TABLE "${s}".sessions ADD COLUMN IF NOT EXISTS persistent BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE "${s}".sessions ADD COLUMN IF NOT EXISTS previous_refresh_hash VARCHAR(255);
      ALTER TABLE "${s}".sessions ADD COLUMN IF NOT EXISTS rotated_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS idx_sessions_previous_refresh_hash
        ON "${s}".sessions(previous_refresh_hash) WHERE previous_refresh_hash IS NOT NULL;
      ALTER TABLE "${s}".sessions DROP CONSTRAINT IF EXISTS sessions_revoked_reason_check;
      ALTER TABLE "${s}".sessions ADD CONSTRAINT sessions_revoked_reason_check
        CHECK (revoked_reason IN (${exports.SESSION_REVOKED_REASONS}));
    `,
    },
    {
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
        name: 'lesson_progress_saved_at',
        ddl: (s) => `
      ALTER TABLE "${s}".lesson_progress ADD COLUMN IF NOT EXISTS progress_saved_at TIMESTAMPTZ;
    `,
    },
    {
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
        name: 'lesson_video_size_confirmed_at',
        ddl: (s) => `
      ALTER TABLE "${s}".lesson_video ADD COLUMN IF NOT EXISTS size_confirmed_at TIMESTAMPTZ;
    `,
    },
    {
        name: 'certificate_id_length',
        ddl: (s) => `
      ALTER TABLE "${s}".certificates ALTER COLUMN certificate_id TYPE VARCHAR(40);
    `,
    },
    {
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
        name: 'enrolment_last_reminded',
        ddl: (s) => `
      ALTER TABLE "${s}".enrolments
        ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS last_reminded_by UUID;
    `,
    },
    {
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
        name: 'course_delete_by_and_files_purged',
        ddl: (s) => `
      ALTER TABLE "${s}".courses
        ADD COLUMN IF NOT EXISTS deleted_by UUID,
        ADD COLUMN IF NOT EXISTS files_purged_at TIMESTAMPTZ;
    `,
    },
    {
        name: 'department_soft_delete',
        ddl: (s) => `
      ALTER TABLE "${s}".departments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
      ALTER TABLE "${s}".departments DROP CONSTRAINT IF EXISTS departments_name_key;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_name_active ON "${s}".departments (name) WHERE deleted_at IS NULL;
    `,
    },
    {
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
        name: 'lesson_video_bunny_total_bytes',
        ddl: (s) => `
      ALTER TABLE "${s}".lesson_video ADD COLUMN IF NOT EXISTS bunny_total_bytes BIGINT;
    `,
    },
    {
        name: 'deleted_and_replaced_content',
        ddl: (s) => `
      ALTER TABLE "${s}".lesson_text_images ADD COLUMN IF NOT EXISTS unused_since TIMESTAMPTZ;
      ALTER TABLE "${s}".lessons ADD COLUMN IF NOT EXISTS files_queued_at TIMESTAMPTZ;
    `,
    },
    {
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
        name: 'sec69-course-closed-access',
        ddl: (s) => `
      ALTER TABLE "${s}".courses ADD COLUMN IF NOT EXISTS closed_access VARCHAR(20) NOT NULL DEFAULT 'completed_only'
        CHECK (closed_access IN ('completed_only','all','none'));
    `,
    },
    {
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
        name: 'op160-quiz-allow-retake-after-pass',
        ddl: (s) => `
      ALTER TABLE "${s}".quizzes ADD COLUMN IF NOT EXISTS allow_retake_after_pass BOOLEAN NOT NULL DEFAULT false;
    `,
    },
    {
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
        name: 'op160-tenant-quiz-defaults',
        ddl: (s) => `
      ALTER TABLE "${s}".tenant_settings ADD COLUMN IF NOT EXISTS quiz_defaults JSONB;
    `,
    },
    {
        name: 'op157-drop-department-user-count',
        ddl: (s) => `
      ALTER TABLE "${s}".departments DROP COLUMN IF EXISTS user_count;
    `,
    },
    {
        name: 'op159-intent-skipped-ended',
        ddl: (s) => `
      ALTER TABLE "${s}".enrolment_intents DROP CONSTRAINT IF EXISTS enrolment_intents_resolution_check;
      ALTER TABLE "${s}".enrolment_intents ADD CONSTRAINT enrolment_intents_resolution_check
        CHECK (resolution IN ('created','updated_due_date','skipped_duplicate','skipped_unenrolled_user','skipped_ended'));
    `,
    },
    {
        name: 'op164-lesson-complete-on-open',
        ddl: (s) => `
      ALTER TABLE "${s}".lessons ADD COLUMN IF NOT EXISTS complete_on_open BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE "${s}".lessons DROP COLUMN IF EXISTS completion_criteria;
      ALTER TABLE "${s}".lesson_text DROP COLUMN IF EXISTS auto_complete_on_scroll;
    `,
    },
    {
        name: 'op180-gallery-seen-image-ids',
        ddl: (s) => `
      ALTER TABLE "${s}".lesson_progress ADD COLUMN IF NOT EXISTS gallery_seen_image_ids UUID[] NOT NULL DEFAULT '{}';
    `,
    },
    {
        name: 'op182-youtube-max-seen-seconds',
        ddl: (s) => `
      ALTER TABLE "${s}".lesson_progress ADD COLUMN IF NOT EXISTS youtube_max_seen_seconds INT;
    `,
    },
    {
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
        name: 'op184-link-button-default',
        ddl: (s) => `
      ALTER TABLE "${s}".lesson_external_link ALTER COLUMN button_label SET DEFAULT 'Open resource';
    `,
    },
    {
        name: 'op238-lesson-play-allowance',
        ddl: (s) => `
      ALTER TABLE "${s}".lesson_progress ADD COLUMN IF NOT EXISTS play_allowance_seconds DOUBLE PRECISION NOT NULL DEFAULT 0;
    `,
    },
    {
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
${(0, designations_seed_1.designationValuesSql)(designations_seed_1.BPCO_DESIGNATIONS)}
      ) AS v(id, name, g_shortcode, dg_name, hierarchy)
      WHERE NOT EXISTS (SELECT 1 FROM "${s}".designations);
    `,
    },
    {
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
        name: 'sw61-audience-enrolments',
        ddl: (s) => `
      ALTER TABLE "${s}".enrolments DROP CONSTRAINT IF EXISTS enrolments_source_type_check;
      ALTER TABLE "${s}".enrolments ADD CONSTRAINT enrolments_source_type_check
        CHECK (source_type IN ('individual','department','cohort','self','auto_renew','manager','audience'));
    `,
    },
];
exports.PUBLIC_MIGRATIONS = [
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
async function applyTenantMigrations(runner, schema) {
    for (const mig of exports.TENANT_MIGRATIONS) {
        await runner.query(mig.ddl(schema));
    }
}
exports.CERTIFICATE_PREFIX_SQL = "UPPER(REGEXP_REPLACE(SUBSTRING(subdomain FROM 1 FOR 6), '[^A-Za-z0-9]', '', 'g'))";
//# sourceMappingURL=tenant-migrations.js.map