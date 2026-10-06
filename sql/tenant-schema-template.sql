--  PART 2: TENANT SCHEMA TEMPLATE
--  Replicated per tenant on provisioning. Replace 'tenant_template' with
--  'tenant_{subdomain}' (e.g., tenant_acme).
--
-- =============================================================================

-- CREATE SCHEMA tenant_template;
-- SET search_path TO tenant_template;

-- =============================================================================
-- MODULE 1: Identity & Sessions
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.1 USERS  §6, §10.4
-- Email-only identity. Password hash here (single source of truth).
-- public.user_directory mirrors (email_hash, tenant_id, tenant_user_id) for central login.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.users (
    id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    -- Email at rest: never plaintext. email_hash = HMAC-SHA256(lower(email)) is the
    -- only look-up key; email_enc = AES-256-GCM ciphertext for display/sending.
    -- See src/common/crypto/email-crypto.ts.
    email_enc                TEXT NOT NULL,
    email_hash               CHAR(64) NOT NULL UNIQUE,
    password_hash            VARCHAR(255),                            -- NULL for Google-only users
    name                     VARCHAR(255) NOT NULL,
    -- Profile fields §10.4
    designation              VARCHAR(255),
    employee_id              VARCHAR(100),
    mobile                   VARCHAR(20),                             -- profile only; NOT used for auth in Phase 1
    joining_date             DATE,
    avatar_url               TEXT,
    -- Org links (FKs added after departments table is created)
    department_id            UUID,
    manager_id               UUID REFERENCES tenant_template.users(id),
    -- Google Sign-In §6.8
    google_id                VARCHAR(255),
    -- TOTP second factor: encrypted seed (readable, to verify codes), hashed
    -- recovery codes, and the last accepted step for replay protection.
    totp_secret_enc          TEXT,
    totp_enabled_at          TIMESTAMPTZ,
    totp_recovery_codes      JSONB,
    totp_last_step           BIGINT,
    -- Status & locking §29.8
    status                   VARCHAR(20) NOT NULL DEFAULT 'active'
                             CHECK (status IN ('active','locked','deactivated','pending_invite')),
    locked_until             TIMESTAMPTZ,                             -- temp lock (future = locked); NULL otherwise
    lock_reason              VARCHAR(50),                             -- 'failed_logins','admin_action','session_abuse','tenant_suspended'
    failed_login_count       INT NOT NULL DEFAULT 0,
    last_failed_login_at     TIMESTAMPTZ,
    last_login_at            TIMESTAMPTZ,
    last_login_country       VARCHAR(2),                              -- §29.6 suspicious login detection
    -- Demo learner expiry §8.1 — non-null only in the demo tenant
    expires_at               TIMESTAMPTZ,
    -- Search vector §30
    search_vector            tsvector,
    -- Meta
    invited_by               UUID REFERENCES tenant_template.users(id),
    invite_accepted_at       TIMESTAMPTZ,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at               TIMESTAMPTZ
);
CREATE INDEX idx_users_email_hash      ON tenant_template.users(email_hash) WHERE deleted_at IS NULL;
CREATE INDEX idx_users_status          ON tenant_template.users(status);
CREATE INDEX idx_users_department      ON tenant_template.users(department_id);
CREATE INDEX idx_users_manager         ON tenant_template.users(manager_id);
CREATE INDEX idx_users_google_id       ON tenant_template.users(google_id) WHERE google_id IS NOT NULL;
CREATE INDEX idx_users_locked_until    ON tenant_template.users(locked_until) WHERE locked_until IS NOT NULL;
CREATE INDEX idx_users_expires_demo    ON tenant_template.users(expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX idx_users_search          ON tenant_template.users USING GIN(search_vector);


-- -----------------------------------------------------------------------------
-- 2.2 USER ROLES  §7.3 multi-role per user
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.user_roles (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id         UUID NOT NULL REFERENCES tenant_template.users(id) ON DELETE CASCADE,
    role            VARCHAR(20) NOT NULL
                    CHECK (role IN ('tenant_admin','manager','instructor','learner')),
    assigned_by     UUID REFERENCES tenant_template.users(id),
    assigned_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, role)
);
CREATE INDEX idx_user_roles_user  ON tenant_template.user_roles(user_id);
CREATE INDEX idx_user_roles_role  ON tenant_template.user_roles(role);


-- -----------------------------------------------------------------------------
-- 2.3 SESSIONS  §29.2 3-cap enforced at app layer
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.sessions (
    id                     UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id                UUID NOT NULL REFERENCES tenant_template.users(id) ON DELETE CASCADE,
    access_token_jti       VARCHAR(64) UNIQUE NOT NULL,
    refresh_token_hash     VARCHAR(255) UNIQUE NOT NULL,
    -- Device §29.3
    client_platform        VARCHAR(20) NOT NULL
                           CHECK (client_platform IN ('web','android','ios')),
    device_label           VARCHAR(255),
    ip_address             INET NOT NULL,
    ip_country             VARCHAR(2),
    user_agent             TEXT,
    -- Lifecycle
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_active_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at             TIMESTAMPTZ NOT NULL,                     -- sliding ~90 days
    revoked_at             TIMESTAMPTZ,
    revoked_reason         VARCHAR(30)
                           CHECK (revoked_reason IN
                                  ('user_logout','evicted_oldest','user_revoked','admin_revoked','expired','suspended',
                                   'email_changed','user_deactivated','password_changed_self'))
);
CREATE INDEX idx_sessions_user_active   ON tenant_template.sessions(user_id, created_at) WHERE revoked_at IS NULL;
CREATE INDEX idx_sessions_jti           ON tenant_template.sessions(access_token_jti) WHERE revoked_at IS NULL;
CREATE INDEX idx_sessions_refresh_hash  ON tenant_template.sessions(refresh_token_hash) WHERE revoked_at IS NULL;
CREATE INDEX idx_sessions_expires       ON tenant_template.sessions(expires_at) WHERE revoked_at IS NULL;


-- -----------------------------------------------------------------------------
-- 2.4 PASSWORD RESET TOKENS  §6.9 30-min expiry
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.password_reset_tokens (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id      UUID NOT NULL REFERENCES tenant_template.users(id) ON DELETE CASCADE,
    token_hash   VARCHAR(255) UNIQUE NOT NULL,
    expires_at   TIMESTAMPTZ NOT NULL,
    used_at      TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_pwd_reset_user    ON tenant_template.password_reset_tokens(user_id);
CREATE INDEX idx_pwd_reset_expires ON tenant_template.password_reset_tokens(expires_at) WHERE used_at IS NULL;


-- -----------------------------------------------------------------------------
-- 2.4b INVITE TOKENS  (Module 2 api-spec §A) — dual-hash, 7-day TTL
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.invite_tokens (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id             UUID NOT NULL REFERENCES tenant_template.users(id) ON DELETE CASCADE,
    token_hash          VARCHAR(255) NOT NULL,   -- bcrypt of the raw token
    token_lookup_hash   VARCHAR(64) NOT NULL,    -- SHA-256 hex for O(1) lookup
    expires_at          TIMESTAMPTZ NOT NULL,    -- created_at + 7 days
    used_at             TIMESTAMPTZ,
    invalidated_at      TIMESTAMPTZ,             -- superseded by a resend
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by          UUID NOT NULL REFERENCES tenant_template.users(id),
    CHECK (NOT (used_at IS NOT NULL AND invalidated_at IS NOT NULL))
);
CREATE UNIQUE INDEX idx_invite_tokens_lookup
    ON tenant_template.invite_tokens(token_lookup_hash);
CREATE INDEX idx_invite_tokens_user_active
    ON tenant_template.invite_tokens(user_id)
    WHERE used_at IS NULL AND invalidated_at IS NULL;
CREATE INDEX idx_invite_tokens_expires
    ON tenant_template.invite_tokens(expires_at)
    WHERE used_at IS NULL AND invalidated_at IS NULL;


-- -----------------------------------------------------------------------------
-- 2.5 FAILED LOGIN ATTEMPTS  §29.8
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.failed_login_attempts (
    id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    -- Attempted address, masked for operators (jo•••@example.com). The full
    -- address is never logged; email_hash correlates attempts on the same one.
    email          VARCHAR(255) NOT NULL,
    email_hash     CHAR(64),
    user_id        UUID REFERENCES tenant_template.users(id),
    ip_address     INET,
    user_agent     TEXT,
    reason         VARCHAR(30) NOT NULL
                   CHECK (reason IN ('wrong_password','no_user','locked','wrong_auth_method','google_email_mismatch')),
    attempted_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_failed_logins_user   ON tenant_template.failed_login_attempts(user_id, attempted_at DESC);
CREATE INDEX idx_failed_logins_email  ON tenant_template.failed_login_attempts(email_hash, attempted_at DESC);
CREATE INDEX idx_failed_logins_ip     ON tenant_template.failed_login_attempts(ip_address, attempted_at DESC);


-- =============================================================================
-- MODULE 2: Org Structure
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.6 DEPARTMENTS  §10.2 flat, tenant-defined
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.departments (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name                 VARCHAR(255) NOT NULL UNIQUE,
    short_code           VARCHAR(20),
    description          TEXT,
    department_head_id   UUID REFERENCES tenant_template.users(id),
    user_count           INT NOT NULL DEFAULT 0,                       -- denormalized; active users only
    search_vector        tsvector,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_departments_head    ON tenant_template.departments(department_head_id);
CREATE INDEX idx_departments_search  ON tenant_template.departments USING GIN(search_vector);

-- Back-fill FK on users
ALTER TABLE tenant_template.users
    ADD CONSTRAINT fk_users_department FOREIGN KEY (department_id) REFERENCES tenant_template.departments(id);


-- -----------------------------------------------------------------------------
-- 2.7 COHORTS  §10.3 reusable, archivable
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.cohorts (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name            VARCHAR(255) NOT NULL,
    description     TEXT,
    status          VARCHAR(15) NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','archived')),
    member_count    INT NOT NULL DEFAULT 0,
    search_vector   tsvector,
    created_by      UUID NOT NULL REFERENCES tenant_template.users(id),
    archived_by     UUID REFERENCES tenant_template.users(id),
    archived_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_cohorts_name_active  ON tenant_template.cohorts(name) WHERE status = 'active';
CREATE INDEX idx_cohorts_status              ON tenant_template.cohorts(status);
CREATE INDEX idx_cohorts_search              ON tenant_template.cohorts USING GIN(search_vector);


-- -----------------------------------------------------------------------------
-- 2.8 COHORT MEMBERS  §10.3
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.cohort_members (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    cohort_id    UUID NOT NULL REFERENCES tenant_template.cohorts(id) ON DELETE CASCADE,
    user_id      UUID NOT NULL REFERENCES tenant_template.users(id) ON DELETE CASCADE,
    added_by     UUID NOT NULL REFERENCES tenant_template.users(id),
    added_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (cohort_id, user_id)
);
CREATE INDEX idx_cohort_members_cohort ON tenant_template.cohort_members(cohort_id);
CREATE INDEX idx_cohort_members_user   ON tenant_template.cohort_members(user_id);



-- =============================================================================
-- MODULE 3: Tenant Settings & Admin Panel
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.9 TENANT SETTINGS  §24, §17.2 single-row config
-- logo_url + primary_color + auth_mode mirrored to public.tenants by app layer.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.tenant_settings (
    id                                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    -- General §24
    timezone_display                  VARCHAR(50) NOT NULL DEFAULT 'Asia/Kolkata',
    gst_number                        VARCHAR(20),
    registered_name                   VARCHAR(255),
    registered_address                TEXT,
    -- Branding §24.1
    logo_url                          TEXT,
    primary_color                     VARCHAR(7) DEFAULT '#2563EB',
    -- Auth (mirrored to public.tenants.auth_mode)
    auth_mode                         VARCHAR(20) NOT NULL DEFAULT 'both'
                                      CHECK (auth_mode IN ('password_only','google_only','both')),
    -- Manager-driven enrolment §14.1, §20.4
    manager_enrolment_enabled         BOOLEAN NOT NULL DEFAULT true,
    -- Master switch: allow force-deleting lessons that already have learner
    -- progress (erases that progress). Off = progress is always preserved.
    allow_lesson_delete_with_progress BOOLEAN NOT NULL DEFAULT false,
    -- Tenant branding logo (Settings → Branding): storage key (Bunny) or local
    -- path. Rendered top-left on certificates; also shown on the settings pages.
    logo_storage_key                  TEXT,
    -- Email sender (Resend) §23.6
    email_sender_name                 VARCHAR(255),
    email_reply_to                    VARCHAR(255),
    -- Certificate signatory (default) §18.3
    default_signatory_name            VARCHAR(255),
    default_signatory_title           VARCHAR(255),
    default_signatory_image_url       TEXT,
    -- Compliance reminders §17.2 (override default 7/2/0 schedule)
    reminder_days_before              JSONB NOT NULL DEFAULT '[7,2,0]'::jsonb,
    -- Storage usage cache (tenant-level rollup) §26.2
    storage_used_bytes                BIGINT NOT NULL DEFAULT 0,
    storage_last_calculated_at        TIMESTAMPTZ,
    -- Search defaults
    recent_search_max                 INT NOT NULL DEFAULT 10,
    -- Meta
    updated_at                        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by                        UUID REFERENCES tenant_template.users(id),
    -- Enforce single row
    is_singleton                      BOOLEAN NOT NULL DEFAULT true UNIQUE CHECK (is_singleton = true),
    bunny_video_delete_after_days INT NOT NULL DEFAULT 30
                            CHECK (bunny_video_delete_after_days BETWEEN 1 AND 3650)
);


-- -----------------------------------------------------------------------------
-- 2.10 TENANT NOTIFICATION SETTINGS  §23.4
-- Per-tenant toggle per event-type per channel. Non-mandatory events only.
-- Mandatory events (defined in public.notification_event_types) ignore these rows.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.tenant_notification_settings (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_key                   VARCHAR(50) NOT NULL,                  -- matches public.notification_event_types.event_key
    in_app_enabled              BOOLEAN NOT NULL DEFAULT true,
    email_enabled               BOOLEAN NOT NULL DEFAULT false,        -- only meaningful for email-eligible events
    -- Recipient override (§23.4): for events like "Course Overdue", admin can set learner only / manager only / both / none
    recipient_override          VARCHAR(30),                           -- NULL = use default; else 'learner','manager','both','none'
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by                  UUID REFERENCES tenant_template.users(id),
    UNIQUE (event_key)
);


-- -----------------------------------------------------------------------------
-- 2.11 TENANT ONBOARDING CHECKLIST  §9.3
-- Tracks first-run guided steps. Surfaced as Super Admin activation funnel.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.tenant_onboarding (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    step_key                    VARCHAR(50) NOT NULL UNIQUE,           -- 'upload_logo','set_color','config_auth','create_dept','invite_users','build_course','first_enrol'
    completed                   BOOLEAN NOT NULL DEFAULT false,
    completed_at                TIMESTAMPTZ,
    completed_by                UUID REFERENCES tenant_template.users(id),
    dismissed                   BOOLEAN NOT NULL DEFAULT false,
    dismissed_at                TIMESTAMPTZ
);


-- -----------------------------------------------------------------------------
-- 2.12 DATA EXPORT REQUESTS  §32.4 DPDPA
-- User or tenant-wide data export jobs.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.data_export_requests (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    requested_by        UUID NOT NULL REFERENCES tenant_template.users(id),
    scope               VARCHAR(20) NOT NULL
                        CHECK (scope IN ('user','tenant')),
    target_user_id      UUID REFERENCES tenant_template.users(id),     -- non-null when scope='user'
    status              VARCHAR(20) NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','processing','ready','failed','expired')),
    archive_url         TEXT,                                          -- signed S3 URL when ready
    archive_size_bytes  BIGINT,
    error_message       TEXT,
    ready_at            TIMESTAMPTZ,
    expires_at          TIMESTAMPTZ,                                   -- archive auto-deleted after this
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_data_export_status   ON tenant_template.data_export_requests(status);
CREATE INDEX idx_data_export_user     ON tenant_template.data_export_requests(target_user_id);


-- =============================================================================
-- MODULE 4: Course Core
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.13 COURSE CATEGORIES  §11.2
-- Tenant-defined catalog filters (Compliance, Technical, Soft Skills, ...).
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.course_categories (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name            VARCHAR(255) NOT NULL UNIQUE,
    description     TEXT,
    color           VARCHAR(7),
    sort_order      INT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- -----------------------------------------------------------------------------
-- 2.14 COURSES  §11 (core) + §15 (drip) + §16 (completion) + §18 (certificate) + §11.6 (re-enrol)
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.courses (
    id                              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    -- Basics §11.2
    title                           VARCHAR(120) NOT NULL,
    slug                            VARCHAR(150) UNIQUE NOT NULL,
    cover_image_url                 TEXT,
    thumbnail_url                   TEXT,                                  -- square 1:1 thumbnail
    short_description               VARCHAR(240) NOT NULL,
    full_description                TEXT,                                  -- rich HTML
    full_description_plain          TEXT,                                  -- M3 §4: plain-text projection for FTS (M8)
    category_id                     UUID REFERENCES tenant_template.course_categories(id),
    estimated_duration_minutes      INT,
    sort_order                      INT NOT NULL DEFAULT 0,                 -- manual "Custom order" (drag-to-reorder)
    -- Lifecycle §11.3
    status                          VARCHAR(15) NOT NULL DEFAULT 'draft'
                                    CHECK (status IN ('draft','published','archived')),
    published_at                    TIMESTAMPTZ,
    archived_at                     TIMESTAMPTZ,
    -- Drip rules §15.1 (5 modes), §15.2 (two-axis scheduling)
    drip_mode                       VARCHAR(30) NOT NULL DEFAULT 'free'
                                    CHECK (drip_mode IN (
                                        'free',
                                        'sequential_lesson',
                                        'sequential_module',
                                        'scheduled',
                                        'scheduled_and_sequential'
                                    )),
    schedule_granularity            VARCHAR(15)                            -- NULL unless drip_mode includes 'scheduled'
                                    CHECK (schedule_granularity IN ('course','module','lesson')),
    schedule_date_mode              VARCHAR(20)
                                    CHECK (schedule_date_mode IN ('relative_enrolment','relative_start','absolute')),
    course_start_date               TIMESTAMPTZ,                           -- used when schedule_date_mode = 'relative_start'
    course_cadence_days             INT,                                   -- used when schedule_granularity = 'course' (e.g., new module every N days)
    -- Completion §16
    completion_quiz_id              UUID,                                  -- FK added after quizzes table; the optional final course quiz
    -- Certificate §18.1
    certificate_trigger             VARCHAR(20) NOT NULL DEFAULT 'on_completion'
                                    CHECK (certificate_trigger IN ('on_completion','on_quiz_pass','both','none')),
    certificate_quiz_id             UUID,                                  -- FK added after quizzes table; required when trigger includes quiz_pass
    -- Signatory override §18.3 (NULL = use tenant default)
    signatory_name_override         VARCHAR(255),
    signatory_title_override        VARCHAR(255),
    signatory_image_url_override    TEXT,
    -- Due dates §11.2 + §14.5
    default_due_date_offset_days    INT,
    -- Validity & re-enrolment §11.6
    validity_period_days            INT,                                   -- NULL = no expiry
    re_enrolment_policy             VARCHAR(20) DEFAULT 'none'
                                    CHECK (re_enrolment_policy IN ('auto_renew','notify_only','none')),
    -- Storage cache §26.2 (sum of lesson storage)
    storage_bytes                   BIGINT NOT NULL DEFAULT 0,
    -- Cached counts (denormalized for dashboards)
    module_count                    INT NOT NULL DEFAULT 0,
    lesson_count                    INT NOT NULL DEFAULT 0,
    enrolment_count                 INT NOT NULL DEFAULT 0,
    completion_count                INT NOT NULL DEFAULT 0,
    -- Search §30
    search_vector                   tsvector,
    -- Ownership §11.5
    owner_id                        UUID NOT NULL REFERENCES tenant_template.users(id),
    created_by                      UUID NOT NULL REFERENCES tenant_template.users(id),
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Drip constraint: scheduled modes require granularity + date_mode
    CONSTRAINT chk_courses_drip_scheduled CHECK (
        (drip_mode NOT IN ('scheduled','scheduled_and_sequential'))
        OR (schedule_granularity IS NOT NULL AND schedule_date_mode IS NOT NULL)
    ),
    deleted_at              TIMESTAMPTZ                                     -- soft delete; its modules and lessons are soft-deleted with it
);
CREATE INDEX idx_courses_status     ON tenant_template.courses(status);
CREATE INDEX idx_courses_category   ON tenant_template.courses(category_id);
CREATE INDEX idx_courses_owner      ON tenant_template.courses(owner_id);
CREATE INDEX idx_courses_search     ON tenant_template.courses USING GIN(search_vector);
CREATE INDEX idx_courses_slug       ON tenant_template.courses(slug);


-- -----------------------------------------------------------------------------
-- 2.15 COURSE COLLABORATORS  §11.5 multi-author edit access
-- Owner is on courses table; this table is for *additional* editors.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.course_collaborators (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    course_id       UUID NOT NULL REFERENCES tenant_template.courses(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES tenant_template.users(id) ON DELETE CASCADE,
    added_by        UUID NOT NULL REFERENCES tenant_template.users(id),
    added_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (course_id, user_id)
);
CREATE INDEX idx_course_collab_course ON tenant_template.course_collaborators(course_id);
CREATE INDEX idx_course_collab_user   ON tenant_template.course_collaborators(user_id);


-- -----------------------------------------------------------------------------
-- 2.16 MODULES  §11.1
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.modules (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    course_id                   UUID NOT NULL REFERENCES tenant_template.courses(id) ON DELETE CASCADE,
    title                       VARCHAR(255) NOT NULL,
    description                 TEXT,
    sort_order                  INT NOT NULL DEFAULT 0,
    -- Schedule for Mode 4/5 with module-level granularity §15.2
    unlock_offset_days          INT,                                       -- for relative date modes
    unlock_absolute_at          TIMESTAMPTZ,                               -- for absolute date mode
    -- Cached counts
    lesson_count                INT NOT NULL DEFAULT 0,
    storage_bytes               BIGINT NOT NULL DEFAULT 0,
    -- Meta
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at              TIMESTAMPTZ                                     -- soft delete; its lessons are soft-deleted with it
);
CREATE INDEX idx_modules_course ON tenant_template.modules(course_id, sort_order);


-- -----------------------------------------------------------------------------
-- 2.17 LESSONS  §12 polymorphic via sub-tables (one per content type)
-- Common fields here; type-specific fields in lesson_video, lesson_pdf, etc.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.lessons (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    module_id                   UUID NOT NULL REFERENCES tenant_template.modules(id) ON DELETE CASCADE,
    course_id                   UUID NOT NULL REFERENCES tenant_template.courses(id),  -- denormalized
    -- Type discriminator §12 (8 types)
    content_type                VARCHAR(20) NOT NULL
                                CHECK (content_type IN (
                                    'video','pdf','audio','text','quiz',
                                    'image_gallery','youtube','external_link'
                                )),
    -- Common §12.9
    title                       VARCHAR(255) NOT NULL,
    description                 TEXT,
    sort_order                  INT NOT NULL DEFAULT 0,
    estimated_duration_minutes  INT,
    is_required                 BOOLEAN NOT NULL DEFAULT true,             -- §15.5 optional lessons skippable
    -- Completion criteria §16.1
    completion_criteria         VARCHAR(20) NOT NULL DEFAULT 'mark_complete'
                                CHECK (completion_criteria IN ('mark_complete','quiz_passed')),
    -- Schedule for Mode 4/5 with lesson-level granularity §15.2
    unlock_offset_days          INT,
    unlock_absolute_at          TIMESTAMPTZ,
    -- Storage tracking §26.2
    storage_bytes               BIGINT NOT NULL DEFAULT 0,
    -- Meta
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at              TIMESTAMPTZ                                     -- soft delete; Bunny asset purged after tenant_settings.bunny_video_delete_after_days
);
CREATE INDEX idx_lessons_module       ON tenant_template.lessons(module_id, sort_order);
CREATE INDEX idx_lessons_course       ON tenant_template.lessons(course_id);
CREATE INDEX idx_lessons_content_type ON tenant_template.lessons(content_type);



-- =============================================================================
-- MODULE 5: Lesson Content (8 type sub-tables)
-- Each row is 1:1 with a lessons row of matching content_type.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.18 LESSON VIDEO  §12.1
-- video_provider_ref = identifier returned by Bunny/Mux/etc.; no URLs stored.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.lesson_video (
    lesson_id                   UUID PRIMARY KEY REFERENCES tenant_template.lessons(id) ON DELETE CASCADE,
    video_provider              VARCHAR(20) NOT NULL
                                CHECK (video_provider IN ('bunny','aws','vimeo','mux','cloudflare','local')),
    video_provider_ref          VARCHAR(500) NOT NULL,
    file_size_bytes             BIGINT NOT NULL,
    duration_seconds            INT,
    -- Processing
    processing_status           VARCHAR(20) NOT NULL DEFAULT 'queued'
                                CHECK (processing_status IN ('queued','processing','ready','failed')),
    processing_progress_pct     INT NOT NULL DEFAULT 0,
    processing_error            TEXT,
    qualities_available         JSONB DEFAULT '[]'::jsonb,                 -- ['240p','480p','720p','1080p']
    -- Thumbnail
    thumbnail_url               TEXT,
    -- Completion threshold §12.1 (default 90%)
    min_watch_percent           INT NOT NULL DEFAULT 90 CHECK (min_watch_percent BETWEEN 1 AND 100),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    bunny_purged_at         TIMESTAMPTZ                                     -- remote Bunny asset deleted at this time
);
CREATE INDEX idx_lesson_video_processing ON tenant_template.lesson_video(processing_status) WHERE processing_status != 'ready';


-- -----------------------------------------------------------------------------
-- 2.19 LESSON PDF  §12.2
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.lesson_pdf (
    lesson_id           UUID PRIMARY KEY REFERENCES tenant_template.lessons(id) ON DELETE CASCADE,
    storage_key         VARCHAR(500) NOT NULL,                              -- S3/object storage key
    file_name           VARCHAR(255) NOT NULL,
    file_size_bytes     BIGINT NOT NULL,
    page_count          INT,
    thumbnail_url       TEXT,
    -- §12.2: completion at last page reached OR explicit mark complete
    auto_complete_on_last_page BOOLEAN NOT NULL DEFAULT true,
    -- Optional: minimum pages a learner must read to complete (null = no minimum)
    min_pages_read      INT CHECK (min_pages_read IS NULL OR min_pages_read >= 1),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- -----------------------------------------------------------------------------
-- 2.20 LESSON AUDIO  §12.3
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.lesson_audio (
    lesson_id           UUID PRIMARY KEY REFERENCES tenant_template.lessons(id) ON DELETE CASCADE,
    storage_key         VARCHAR(500) NOT NULL,
    file_name           VARCHAR(255) NOT NULL,
    file_size_bytes     BIGINT NOT NULL,
    file_format         VARCHAR(10) NOT NULL CHECK (file_format IN ('mp3','m4a')),
    duration_seconds    INT,
    -- Completion §12.3
    min_listen_percent  INT NOT NULL DEFAULT 90 CHECK (min_listen_percent BETWEEN 1 AND 100),
    thumbnail_url       TEXT,                                  -- optional cover image for the track
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- -----------------------------------------------------------------------------
-- 2.21 LESSON TEXT  §12.4
-- Rich-text content authored in editor; embedded images stored via lesson_text_images.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.lesson_text (
    lesson_id           UUID PRIMARY KEY REFERENCES tenant_template.lessons(id) ON DELETE CASCADE,
    content_html        TEXT NOT NULL,                                      -- sanitized HTML
    -- Completion §12.4: scroll past bottom OR explicit
    auto_complete_on_scroll BOOLEAN NOT NULL DEFAULT true,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- -----------------------------------------------------------------------------
-- 2.22 LESSON IMAGE GALLERY  §12.6
-- Container only; images in lesson_gallery_images.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.lesson_image_gallery (
    lesson_id           UUID PRIMARY KEY REFERENCES tenant_template.lessons(id) ON DELETE CASCADE,
    image_count         INT NOT NULL DEFAULT 0,
    -- Optional: minimum images a learner must view to complete (null = no minimum)
    min_images_viewed   INT CHECK (min_images_viewed IS NULL OR min_images_viewed >= 1),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- -----------------------------------------------------------------------------
-- 2.23 LESSON GALLERY IMAGES  §12.6
-- Individual images in a gallery, ordered.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.lesson_gallery_images (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    lesson_id           UUID NOT NULL REFERENCES tenant_template.lesson_image_gallery(lesson_id) ON DELETE CASCADE,
    storage_key         VARCHAR(500) NOT NULL,
    file_name           VARCHAR(255) NOT NULL,
    file_size_bytes     BIGINT NOT NULL,
    caption             TEXT,
    sort_order          INT NOT NULL DEFAULT 0,
    width               INT,
    height              INT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_gallery_images_lesson ON tenant_template.lesson_gallery_images(lesson_id, sort_order);


-- -----------------------------------------------------------------------------
-- 2.24 LESSON YOUTUBE  §12.7
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.lesson_youtube (
    lesson_id           UUID PRIMARY KEY REFERENCES tenant_template.lessons(id) ON DELETE CASCADE,
    youtube_video_id    VARCHAR(20) NOT NULL,                               -- the 11-char YouTube ID
    youtube_url         TEXT NOT NULL,                                      -- original URL pasted by instructor
    -- Cached metadata (best-effort, refreshed periodically)
    cached_title        VARCHAR(255),
    cached_thumbnail    TEXT,
    cached_duration_sec INT,
    metadata_fetched_at TIMESTAMPTZ,
    -- Completion §12.7
    min_watch_percent   INT CHECK (min_watch_percent BETWEEN 1 AND 100),    -- NULL = explicit mark only
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- -----------------------------------------------------------------------------
-- 2.25 LESSON EXTERNAL LINK  §12.8
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.lesson_external_link (
    lesson_id           UUID PRIMARY KEY REFERENCES tenant_template.lessons(id) ON DELETE CASCADE,
    external_url        TEXT NOT NULL,
    button_label        VARCHAR(100) NOT NULL DEFAULT 'Open Resource',
    short_description   TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- =============================================================================
-- MODULE 6: Quiz & Assessment Engine  §13
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.26 QUIZZES  §13.2 quiz configuration
-- A quiz can be attached to a lesson (content_type='quiz') OR referenced as the
-- course's final/certificate quiz (courses.completion_quiz_id / certificate_quiz_id).
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.quizzes (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    course_id                   UUID NOT NULL REFERENCES tenant_template.courses(id) ON DELETE CASCADE,
    -- Optional 1:1 lesson link (NULL if this quiz is the course-level final/cert quiz)
    lesson_id                   UUID UNIQUE REFERENCES tenant_template.lessons(id) ON DELETE CASCADE,
    title                       VARCHAR(255) NOT NULL,
    description                 TEXT,
    instructions                TEXT,
    -- Configuration §13.2
    pass_mark_percent           INT NOT NULL DEFAULT 70 CHECK (pass_mark_percent BETWEEN 1 AND 100),
    randomise_question_order    BOOLEAN NOT NULL DEFAULT false,
    randomise_option_order      BOOLEAN NOT NULL DEFAULT false,
    max_attempts                INT,                                        -- NULL = unlimited
    cooldown_hours              INT,                                        -- between attempts; NULL = none
    time_limit_minutes          INT,                                        -- per attempt; NULL = none
    show_correct_answers        VARCHAR(20) NOT NULL DEFAULT 'always'
                                CHECK (show_correct_answers IN ('always','never','only_after_pass')),
    show_explanations           BOOLEAN NOT NULL DEFAULT true,
    questions_per_screen        VARCHAR(10) NOT NULL DEFAULT 'one'
                                CHECK (questions_per_screen IN ('one','all')),
    -- Cached stats §21.5
    question_count              INT NOT NULL DEFAULT 0,
    total_points                INT NOT NULL DEFAULT 0,
    attempt_count               INT NOT NULL DEFAULT 0,
    avg_score_percent           DECIMAL(5,2),
    pass_rate_percent           DECIMAL(5,2),
    -- Meta
    created_by                  UUID NOT NULL REFERENCES tenant_template.users(id),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_quizzes_course ON tenant_template.quizzes(course_id);
CREATE INDEX idx_quizzes_lesson ON tenant_template.quizzes(lesson_id);

-- Back-fill course → quiz FKs now that quizzes exists
ALTER TABLE tenant_template.courses
    ADD CONSTRAINT fk_courses_completion_quiz  FOREIGN KEY (completion_quiz_id)  REFERENCES tenant_template.quizzes(id),
    ADD CONSTRAINT fk_courses_certificate_quiz FOREIGN KEY (certificate_quiz_id) REFERENCES tenant_template.quizzes(id);


-- -----------------------------------------------------------------------------
-- 2.27 QUIZ QUESTIONS  §13.1
-- Per-quiz pool (no sharing across quizzes in Phase 1).
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.quiz_questions (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    quiz_id             UUID NOT NULL REFERENCES tenant_template.quizzes(id) ON DELETE CASCADE,
    question_type       VARCHAR(20) NOT NULL
                        CHECK (question_type IN ('single_choice','multiple_choice','true_false')),
    question_text       TEXT NOT NULL,
    explanation         TEXT,                                               -- shown after submission (per §13.2)
    points              INT NOT NULL DEFAULT 1 CHECK (points >= 1),
    -- For multiple_choice (§13.5)
    partial_credit_enabled BOOLEAN NOT NULL DEFAULT false,
    sort_order          INT NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_quiz_questions_quiz ON tenant_template.quiz_questions(quiz_id, sort_order);


-- -----------------------------------------------------------------------------
-- 2.28 QUIZ QUESTION OPTIONS  §13.1
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.quiz_question_options (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    question_id     UUID NOT NULL REFERENCES tenant_template.quiz_questions(id) ON DELETE CASCADE,
    option_text     TEXT NOT NULL,
    is_correct      BOOLEAN NOT NULL DEFAULT false,
    sort_order      INT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_quiz_options_question ON tenant_template.quiz_question_options(question_id, sort_order);


-- -----------------------------------------------------------------------------
-- 2.29 QUIZ ATTEMPTS  §13.4 + §13.7 attempt history
-- One row per learner attempt of a quiz (in the context of an enrolment).
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.quiz_attempts (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    quiz_id                 UUID NOT NULL REFERENCES tenant_template.quizzes(id),
    user_id                 UUID NOT NULL REFERENCES tenant_template.users(id),
    enrolment_id            UUID NOT NULL,                                  -- FK added after enrolments table
    attempt_number          INT NOT NULL,                                   -- 1, 2, 3, ...
    -- Snapshots at attempt start (so post-edit quiz changes don't invalidate scoring)
    total_questions         INT NOT NULL,
    total_points            INT NOT NULL,
    pass_mark_percent       INT NOT NULL,
    -- Results (filled on submit)
    earned_points           INT NOT NULL DEFAULT 0,
    correct_count           INT NOT NULL DEFAULT 0,
    score_percent           DECIMAL(5,2),
    passed                  BOOLEAN,
    -- Lifecycle
    status                  VARCHAR(15) NOT NULL DEFAULT 'in_progress'
                            CHECK (status IN ('in_progress','submitted','abandoned','timed_out')),
    started_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    submitted_at            TIMESTAMPTZ,
    time_spent_seconds      INT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_quiz_attempts_user_quiz   ON tenant_template.quiz_attempts(user_id, quiz_id, attempt_number);
CREATE INDEX idx_quiz_attempts_enrolment   ON tenant_template.quiz_attempts(enrolment_id);
CREATE INDEX idx_quiz_attempts_status      ON tenant_template.quiz_attempts(status, started_at) WHERE status = 'in_progress';


-- -----------------------------------------------------------------------------
-- 2.30 QUIZ ATTEMPT ANSWERS  §13.7
-- One row per question per attempt.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.quiz_attempt_answers (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    attempt_id              UUID NOT NULL REFERENCES tenant_template.quiz_attempts(id) ON DELETE CASCADE,
    question_id             UUID NOT NULL REFERENCES tenant_template.quiz_questions(id),
    selected_option_ids     UUID[] NOT NULL DEFAULT '{}',                   -- supports single + multi
    is_correct              BOOLEAN,                                        -- NULL until graded
    points_earned           DECIMAL(8,2),                                   -- decimal for partial-credit math
    answered_at             TIMESTAMPTZ DEFAULT now(),
    UNIQUE (attempt_id, question_id)
);
CREATE INDEX idx_quiz_answers_attempt ON tenant_template.quiz_attempt_answers(attempt_id);


-- =============================================================================
-- MODULE 7: Enrolment & Access Rules  §14
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.31 ENROLMENTS  §14
-- One row per (user × course). enrolment_source freezes the dept/cohort id at
-- enrolment time so subsequent moves don't break audit trail (§10.3, §10.2).
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.enrolments (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    course_id                   UUID NOT NULL REFERENCES tenant_template.courses(id),
    user_id                     UUID NOT NULL REFERENCES tenant_template.users(id),
    -- Source (§14.2, §14.4) — frozen snapshot
    source_type                 VARCHAR(15) NOT NULL
                                CHECK (source_type IN ('individual','department','cohort','self','auto_renew','manager')),
    source_department_id        UUID REFERENCES tenant_template.departments(id),
    source_cohort_id            UUID REFERENCES tenant_template.cohorts(id),
    enrolled_by                 UUID REFERENCES tenant_template.users(id),  -- NULL for auto_renew system action
    -- Lifecycle §14.3
    status                      VARCHAR(15) NOT NULL DEFAULT 'active'
                                CHECK (status IN ('active','completed','expired','cancelled')),
    -- Dates §14.4
    enrolled_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at                  TIMESTAMPTZ,                                -- set on first lesson access
    completed_at                TIMESTAMPTZ,
    expires_at                  TIMESTAMPTZ,                                -- set when validity_period_days applies
    cancelled_at                TIMESTAMPTZ,
    cancelled_by                UUID REFERENCES tenant_template.users(id),
    -- Due date §14.5, §17
    due_date                    TIMESTAMPTZ,
    is_overdue                  BOOLEAN NOT NULL DEFAULT false,             -- maintained by daily job
    overdue_flagged_at          TIMESTAMPTZ,
    -- Progress §14.4
    progress_percent            DECIMAL(5,2) NOT NULL DEFAULT 0,
    lessons_completed_count     INT NOT NULL DEFAULT 0,
    total_required_lessons      INT NOT NULL DEFAULT 0,                     -- snapshot at enrolment (may drift; recomputed nightly)
    current_lesson_id           UUID REFERENCES tenant_template.lessons(id),
    last_accessed_at            TIMESTAMPTZ,
    -- Re-enrolment §11.6 / §16.6
    previous_enrolment_id       UUID REFERENCES tenant_template.enrolments(id),
    preserve_prior_progress     BOOLEAN NOT NULL DEFAULT false,
    -- Meta
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- §14.6: one ACTIVE enrolment per (course,user); historical enrolments can coexist
    -- Enforced as partial unique index below
    CONSTRAINT chk_source_consistency CHECK (
        (source_type = 'department' AND source_department_id IS NOT NULL) OR
        (source_type = 'cohort'     AND source_cohort_id     IS NOT NULL) OR
        (source_type NOT IN ('department','cohort'))
    )
);
CREATE UNIQUE INDEX idx_enrolments_active_uniq
    ON tenant_template.enrolments(user_id, course_id) WHERE status = 'active';
CREATE INDEX idx_enrolments_user        ON tenant_template.enrolments(user_id, status);
CREATE INDEX idx_enrolments_course      ON tenant_template.enrolments(course_id, status);
CREATE INDEX idx_enrolments_due         ON tenant_template.enrolments(due_date) WHERE status = 'active' AND due_date IS NOT NULL;
CREATE INDEX idx_enrolments_overdue     ON tenant_template.enrolments(is_overdue, due_date) WHERE is_overdue = true;
CREATE INDEX idx_enrolments_expires     ON tenant_template.enrolments(expires_at) WHERE expires_at IS NOT NULL AND status = 'active';
CREATE INDEX idx_enrolments_completed   ON tenant_template.enrolments(course_id, completed_at) WHERE status = 'completed';

-- Back-fill quiz_attempts FK now that enrolments exists
ALTER TABLE tenant_template.quiz_attempts
    ADD CONSTRAINT fk_quiz_attempts_enrolment FOREIGN KEY (enrolment_id) REFERENCES tenant_template.enrolments(id);


-- -----------------------------------------------------------------------------
-- 2.32 ENROLMENT INTENTS  §14.6
-- Logs every enrolment intent (including duplicates that didn't create a new
-- enrolment) for audit. The actual single enrolment lives in enrolments.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.enrolment_intents (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    course_id                   UUID NOT NULL REFERENCES tenant_template.courses(id),
    user_id                     UUID NOT NULL REFERENCES tenant_template.users(id),
    source_type                 VARCHAR(15) NOT NULL,
    source_department_id        UUID REFERENCES tenant_template.departments(id),
    source_cohort_id            UUID REFERENCES tenant_template.cohorts(id),
    requested_by                UUID REFERENCES tenant_template.users(id),
    requested_due_date          TIMESTAMPTZ,
    -- Resolution: created a new enrolment, updated existing, or skipped
    resolution                  VARCHAR(20) NOT NULL
                                CHECK (resolution IN ('created','updated_due_date','skipped_duplicate','skipped_unenrolled_user')),
    resulting_enrolment_id      UUID REFERENCES tenant_template.enrolments(id),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_enrolment_intents_user   ON tenant_template.enrolment_intents(user_id);
CREATE INDEX idx_enrolment_intents_course ON tenant_template.enrolment_intents(course_id);



-- =============================================================================
-- MODULE 8: Progress, Completion & Compliance  §16, §17
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.33 LESSON PROGRESS  §16 + §14.4
-- One row per (enrolment × lesson). Created lazily on first access.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.lesson_progress (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    enrolment_id            UUID NOT NULL REFERENCES tenant_template.enrolments(id) ON DELETE CASCADE,
    lesson_id               UUID NOT NULL REFERENCES tenant_template.lessons(id),
    user_id                 UUID NOT NULL REFERENCES tenant_template.users(id),     -- denormalized
    course_id               UUID NOT NULL REFERENCES tenant_template.courses(id),   -- denormalized
    -- State §16.1
    status                  VARCHAR(20) NOT NULL DEFAULT 'not_started'
                            CHECK (status IN ('not_started','in_progress','completed','skipped')),
    -- Position tracking per content type
    video_position_seconds  INT,
    video_max_seen_seconds  INT,                                                    -- furthest point reached (for min_watch_percent)
    audio_position_seconds  INT,
    audio_max_seen_seconds  INT,
    pdf_last_page           INT,
    pdf_max_page_reached    INT,
    gallery_position        INT,                                                    -- index of last viewed image
    gallery_max_seen        INT,
    text_scrolled_to_bottom BOOLEAN NOT NULL DEFAULT false,
    youtube_max_percent     INT,
    external_link_visited   BOOLEAN NOT NULL DEFAULT false,
    -- Quiz reference (if lesson is a quiz, latest attempt summary cached here)
    latest_attempt_id       UUID REFERENCES tenant_template.quiz_attempts(id),
    best_score_percent      DECIMAL(5,2),
    -- Time
    time_spent_seconds      INT NOT NULL DEFAULT 0,
    first_accessed_at       TIMESTAMPTZ,
    last_accessed_at        TIMESTAMPTZ,
    completed_at            TIMESTAMPTZ,
    -- Meta
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (enrolment_id, lesson_id)
);
CREATE INDEX idx_lesson_progress_enrolment ON tenant_template.lesson_progress(enrolment_id, status);
CREATE INDEX idx_lesson_progress_user      ON tenant_template.lesson_progress(user_id, course_id);
CREATE INDEX idx_lesson_progress_lesson    ON tenant_template.lesson_progress(lesson_id, status);


-- -----------------------------------------------------------------------------
-- 2.34 MODULE PROGRESS  §16 (derived, cached for performance)
-- One row per (enrolment × module). Useful for module-gated drip (Mode 3).
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.module_progress (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    enrolment_id            UUID NOT NULL REFERENCES tenant_template.enrolments(id) ON DELETE CASCADE,
    module_id               UUID NOT NULL REFERENCES tenant_template.modules(id),
    user_id                 UUID NOT NULL REFERENCES tenant_template.users(id),
    course_id               UUID NOT NULL REFERENCES tenant_template.courses(id),
    lessons_completed       INT NOT NULL DEFAULT 0,
    total_required_lessons  INT NOT NULL,
    status                  VARCHAR(20) NOT NULL DEFAULT 'not_started'
                            CHECK (status IN ('not_started','in_progress','completed')),
    completed_at            TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (enrolment_id, module_id)
);
CREATE INDEX idx_module_progress_enrolment ON tenant_template.module_progress(enrolment_id);


-- -----------------------------------------------------------------------------
-- 2.35 DUE DATE REMINDERS  §17.2
-- Idempotency record: which reminders have already been delivered for which enrolment.
-- Prevents duplicate notifications if the daily job re-runs.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.due_date_reminders (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    enrolment_id    UUID NOT NULL REFERENCES tenant_template.enrolments(id) ON DELETE CASCADE,
    reminder_type   VARCHAR(20) NOT NULL
                    CHECK (reminder_type IN ('7_day','2_day','due_today','overdue')),
    sent_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (enrolment_id, reminder_type)
);
CREATE INDEX idx_due_reminders_enrolment ON tenant_template.due_date_reminders(enrolment_id);


-- =============================================================================
-- MODULE 9: Certificates  §18
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.36 CERTIFICATES  §18
-- Generated on demand the first time the learner views/downloads (§18.4).
-- A single enrolment can have up to two certificates (when trigger='both'):
-- completion + quiz_pass.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.certificates (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    -- Global ID matches public.certificate_registry.certificate_id format
    certificate_id              VARCHAR(24) UNIQUE NOT NULL,                -- 'ELV-XXXX-XXXX-XXXX'
    -- Source enrolment
    enrolment_id                UUID NOT NULL REFERENCES tenant_template.enrolments(id),
    user_id                     UUID NOT NULL REFERENCES tenant_template.users(id),
    course_id                   UUID NOT NULL REFERENCES tenant_template.courses(id),
    -- Trigger type (one of the two when both): 'completion' OR 'quiz_pass'
    certificate_type            VARCHAR(15) NOT NULL
                                CHECK (certificate_type IN ('completion','quiz_pass')),
    quiz_id                     UUID REFERENCES tenant_template.quizzes(id),    -- non-null when type='quiz_pass'
    -- Snapshots frozen at issue time (§18.2)
    learner_name_snapshot       VARCHAR(255) NOT NULL,
    learner_designation         VARCHAR(255),
    course_title_snapshot       VARCHAR(255) NOT NULL,
    tenant_name_snapshot        VARCHAR(255) NOT NULL,
    tenant_registered_name      VARCHAR(255),                               -- for footer
    tenant_logo_url             TEXT,
    signatory_name              VARCHAR(255),
    signatory_title             VARCHAR(255),
    signatory_image_url         TEXT,
    score_percent               DECIMAL(5,2),                               -- quiz_pass certs
    -- Dates
    issued_at                   TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at                  TIMESTAMPTZ,                                -- NULL = perpetual
    -- Status §18.6 + §18.8
    is_revoked                  BOOLEAN NOT NULL DEFAULT false,
    revoked_at                  TIMESTAMPTZ,
    revoked_by                  UUID REFERENCES tenant_template.users(id),
    revoked_reason              TEXT,
    -- PDF cache §18.4
    pdf_url                     TEXT,
    pdf_generated_at            TIMESTAMPTZ,
    pdf_storage_key             VARCHAR(500),
    -- Download tracking
    first_downloaded_at         TIMESTAMPTZ,
    download_count              INT NOT NULL DEFAULT 0,
    -- Verification URL §18.6: built from certificate_id at runtime
    -- Meta
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (enrolment_id, certificate_type)
);
CREATE INDEX idx_certificates_user     ON tenant_template.certificates(user_id);
CREATE INDEX idx_certificates_course   ON tenant_template.certificates(course_id);
CREATE INDEX idx_certificates_expires  ON tenant_template.certificates(expires_at) WHERE expires_at IS NOT NULL AND is_revoked = false;


-- =============================================================================
-- MODULE 10: Notifications  §23
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.37 NOTIFICATIONS  §23 in-app inbox per user
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.notifications (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id         UUID NOT NULL REFERENCES tenant_template.users(id) ON DELETE CASCADE,
    event_key       VARCHAR(50) NOT NULL,                                   -- matches public.notification_event_types.event_key
    title           VARCHAR(255) NOT NULL,
    body            TEXT NOT NULL,
    icon            VARCHAR(30),
    priority        VARCHAR(10) NOT NULL DEFAULT 'normal'
                    CHECK (priority IN ('low','normal','high')),
    -- Action / deep link
    action_url      VARCHAR(500),
    action_label    VARCHAR(100),
    -- Context (entity refs as JSON)
    metadata        JSONB DEFAULT '{}'::jsonb,
    -- Read state §23.3
    is_read         BOOLEAN NOT NULL DEFAULT false,
    read_at         TIMESTAMPTZ,
    read_on_device  VARCHAR(20),                                            -- 'web','android','ios'
    -- Archive §23.3
    is_archived     BOOLEAN NOT NULL DEFAULT false,
    archived_at     TIMESTAMPTZ,
    -- Meta
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_user_unread ON tenant_template.notifications(user_id, is_read, created_at DESC) WHERE is_archived = false;
CREATE INDEX idx_notifications_user_all    ON tenant_template.notifications(user_id, created_at DESC);
CREATE INDEX idx_notifications_archive     ON tenant_template.notifications(created_at) WHERE is_archived = false;


-- -----------------------------------------------------------------------------
-- 2.38 USER NOTIFICATION PREFERENCES  §23.5
-- Per-user opt-out for non-mandatory events. Mandatory events ignore these.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.user_notification_preferences (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id         UUID NOT NULL REFERENCES tenant_template.users(id) ON DELETE CASCADE,
    event_key       VARCHAR(50) NOT NULL,
    in_app_enabled  BOOLEAN NOT NULL DEFAULT true,
    email_enabled   BOOLEAN NOT NULL DEFAULT true,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, event_key)
);
CREATE INDEX idx_user_notif_prefs_user ON tenant_template.user_notification_preferences(user_id);


-- -----------------------------------------------------------------------------
-- 2.39 EMAIL LOGS  §23.6, §23.7 Resend
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.email_logs (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id             UUID REFERENCES tenant_template.users(id),
    notification_id     UUID REFERENCES tenant_template.notifications(id),
    recipient           VARCHAR(255) NOT NULL,
    subject             VARCHAR(255) NOT NULL,
    template_key        VARCHAR(100) NOT NULL,
    event_key           VARCHAR(50),
    -- Resend tracking
    resend_message_id   VARCHAR(255),
    status              VARCHAR(15) NOT NULL DEFAULT 'queued'
                        CHECK (status IN ('queued','sent','delivered','bounced','complained','failed')),
    -- Webhook events
    sent_at             TIMESTAMPTZ,
    delivered_at        TIMESTAMPTZ,
    bounced_at          TIMESTAMPTZ,
    complained_at       TIMESTAMPTZ,
    bounce_type         VARCHAR(20),                                        -- 'hard','soft','transient'
    error_message       TEXT,
    -- Meta
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_email_logs_user     ON tenant_template.email_logs(user_id, created_at DESC);
CREATE INDEX idx_email_logs_status   ON tenant_template.email_logs(status, created_at DESC);
CREATE INDEX idx_email_logs_recipient ON tenant_template.email_logs(recipient, created_at DESC);


-- =============================================================================
-- MODULE 11: Content Storage & Files  §28
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.40 FILE UPLOADS  §28.2 non-video files
-- Generic registry for any object-storage file used by the tenant.
-- Lesson sub-tables reference storage_key directly; this table is the upload-side log.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.file_uploads (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    storage_key         VARCHAR(500) UNIQUE NOT NULL,                       -- 'tenants/{tenantId}/{type}/{uuid}.{ext}'
    file_type           VARCHAR(20) NOT NULL
                        CHECK (file_type IN ('pdf','audio','image','avatar','logo','certificate_pdf','export_archive','other')),
    file_name           VARCHAR(255) NOT NULL,
    content_type        VARCHAR(100) NOT NULL,
    file_size_bytes     BIGINT NOT NULL,
    file_hash_sha256    VARCHAR(64),                                        -- for dedup detection
    -- Linkage (varies by file_type; nullable)
    course_id           UUID REFERENCES tenant_template.courses(id),
    lesson_id           UUID REFERENCES tenant_template.lessons(id),
    user_id             UUID REFERENCES tenant_template.users(id),
    -- Lifecycle
    status              VARCHAR(15) NOT NULL DEFAULT 'uploaded'
                        CHECK (status IN ('uploading','uploaded','deleted','orphaned')),
    uploaded_by         UUID NOT NULL REFERENCES tenant_template.users(id),
    uploaded_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at          TIMESTAMPTZ
);
CREATE INDEX idx_file_uploads_lesson    ON tenant_template.file_uploads(lesson_id);
CREATE INDEX idx_file_uploads_course    ON tenant_template.file_uploads(course_id);
CREATE INDEX idx_file_uploads_status    ON tenant_template.file_uploads(status);
CREATE INDEX idx_file_uploads_hash      ON tenant_template.file_uploads(file_hash_sha256) WHERE file_hash_sha256 IS NOT NULL;


-- -----------------------------------------------------------------------------
-- 2.41 VIDEO UPLOADS  §28.1 video pipeline
-- Tracks Bunny/Mux/etc. video references separate from generic file_uploads.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.video_uploads (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    lesson_id               UUID UNIQUE REFERENCES tenant_template.lessons(id) ON DELETE SET NULL,
    course_id               UUID REFERENCES tenant_template.courses(id),
    video_provider          VARCHAR(20) NOT NULL
                            CHECK (video_provider IN ('bunny','aws','vimeo','mux','cloudflare')),
    video_provider_ref      VARCHAR(500) NOT NULL,
    original_filename       VARCHAR(255) NOT NULL,
    file_size_bytes         BIGINT NOT NULL,
    duration_seconds        INT,
    -- Processing
    processing_status       VARCHAR(20) NOT NULL DEFAULT 'queued'
                            CHECK (processing_status IN ('queued','uploading','processing','ready','failed','deleted')),
    processing_progress_pct INT NOT NULL DEFAULT 0,
    processing_error        TEXT,
    qualities_available     JSONB DEFAULT '[]'::jsonb,
    thumbnail_url           TEXT,
    -- Meta
    uploaded_by             UUID NOT NULL REFERENCES tenant_template.users(id),
    uploaded_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at            TIMESTAMPTZ,
    deleted_at              TIMESTAMPTZ
);
CREATE INDEX idx_video_uploads_status   ON tenant_template.video_uploads(processing_status) WHERE processing_status != 'ready';
CREATE INDEX idx_video_uploads_course   ON tenant_template.video_uploads(course_id);


-- -----------------------------------------------------------------------------
-- 2.42 RESUMABLE UPLOAD JOBS  §28.3 TUS protocol state
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.resumable_upload_jobs (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    upload_token            VARCHAR(255) UNIQUE NOT NULL,                   -- client-side handle
    initiated_by            UUID NOT NULL REFERENCES tenant_template.users(id),
    target_type             VARCHAR(20) NOT NULL
                            CHECK (target_type IN ('video','pdf','audio','image','other')),
    target_lesson_id        UUID REFERENCES tenant_template.lessons(id),
    target_course_id        UUID REFERENCES tenant_template.courses(id),
    filename                VARCHAR(255) NOT NULL,
    content_type            VARCHAR(100) NOT NULL,
    total_size_bytes        BIGINT NOT NULL,
    bytes_received          BIGINT NOT NULL DEFAULT 0,
    -- Provider-side context (multipart upload ID for S3, TUS ID for Bunny, etc.)
    provider_upload_id      VARCHAR(500),
    storage_key             VARCHAR(500),
    -- Lifecycle
    status                  VARCHAR(15) NOT NULL DEFAULT 'initiated'
                            CHECK (status IN ('initiated','uploading','completed','failed','expired','cancelled')),
    error_message           TEXT,
    expires_at              TIMESTAMPTZ NOT NULL,                           -- TUS upload expires
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at            TIMESTAMPTZ
);
CREATE INDEX idx_resumable_upload_status ON tenant_template.resumable_upload_jobs(status) WHERE status IN ('initiated','uploading');
CREATE INDEX idx_resumable_upload_token  ON tenant_template.resumable_upload_jobs(upload_token);
CREATE INDEX idx_resumable_upload_expires ON tenant_template.resumable_upload_jobs(expires_at) WHERE status IN ('initiated','uploading');


-- =============================================================================
-- MODULE 12: Activity & Audit Logs  §31
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.43 AUDIT LOGS  §31
-- Append-only (enforced at app/DB role level — REVOKE UPDATE,DELETE from app user).
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.audit_logs (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    -- Actor §31.2
    user_id         UUID REFERENCES tenant_template.users(id),              -- NULL for system actions
    actor_label     VARCHAR(255),                                           -- denormalized for stable display after user delete
    -- Action §31.1
    action          VARCHAR(100) NOT NULL,
    category        VARCHAR(30) NOT NULL                                    -- groups events for filtering
                    CHECK (category IN (
                        'user','role','session','login','password',
                        'org','department','cohort',
                        'course','module','lesson','quiz','enrolment',
                        'progress','certificate',
                        'tenant_config','branding','notification_settings','auth_config',
                        'billing','plan','invoice','payment','export'
                    )),
    -- Target §31.2
    entity_type     VARCHAR(50),
    entity_id       UUID,
    entity_label    VARCHAR(255),                                           -- denormalized human label
    -- Changes §31.2 (before/after for change-type actions)
    before_value    JSONB,
    after_value     JSONB,
    details         JSONB,                                                  -- freeform context
    -- Security signals §31.2
    ip_address      INET,
    user_agent      TEXT,
    -- Meta
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_logs_created     ON tenant_template.audit_logs(created_at DESC);
CREATE INDEX idx_audit_logs_user        ON tenant_template.audit_logs(user_id, created_at DESC);
CREATE INDEX idx_audit_logs_action      ON tenant_template.audit_logs(action, created_at DESC);
CREATE INDEX idx_audit_logs_category    ON tenant_template.audit_logs(category, created_at DESC);
CREATE INDEX idx_audit_logs_entity      ON tenant_template.audit_logs(entity_type, entity_id);


-- -----------------------------------------------------------------------------
-- 2.44 AUDIT LOGS ARCHIVE  §31.5 cold storage
-- Identical structure; logs > 12 months migrate here from a nightly job.
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.audit_logs_archive (LIKE tenant_template.audit_logs INCLUDING ALL);


-- =============================================================================
-- MODULE 13: Search  §30
-- Search vector columns already added to users, courses, cohorts, departments.
-- This module adds the search_logs analytics table.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 2.45 SEARCH LOGS  §30.2 recent searches per user + analytics
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.search_logs (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id                 UUID NOT NULL REFERENCES tenant_template.users(id) ON DELETE CASCADE,
    query                   VARCHAR(255) NOT NULL,
    result_count            INT NOT NULL DEFAULT 0,
    context                 VARCHAR(20) NOT NULL
                            CHECK (context IN ('admin','learner','instructor','manager')),
    clicked_entity_type     VARCHAR(50),
    clicked_entity_id       UUID,
    client_platform         VARCHAR(20),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_search_logs_user    ON tenant_template.search_logs(user_id, created_at DESC);
CREATE INDEX idx_search_logs_created ON tenant_template.search_logs(created_at DESC);


-- -----------------------------------------------------------------------------
-- REPORT EXPORTS  §5 CSV export lifecycle
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.report_exports (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    report_type             VARCHAR(40) NOT NULL,
    status                  VARCHAR(20) NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending','ready','failed','expired')),
    filters                 JSONB NOT NULL DEFAULT '{}'::jsonb,
    row_count               INTEGER,
    file_size_bytes         BIGINT,
    truncated               BOOLEAN NOT NULL DEFAULT false,
    file_path               TEXT,
    filename                VARCHAR(255),
    error_code              VARCHAR(60),
    error_message           TEXT,
    requested_by            UUID NOT NULL REFERENCES tenant_template.users(id) ON DELETE CASCADE,
    requested_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at            TIMESTAMPTZ,
    expires_at              TIMESTAMPTZ
);
CREATE INDEX idx_report_exports_requester ON tenant_template.report_exports(requested_by, requested_at DESC);


-- -----------------------------------------------------------------------------
-- M6 CERTIFICATES  signatories + template + additive cert/course columns
-- -----------------------------------------------------------------------------
CREATE TABLE tenant_template.certificate_signatories (
    id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id             UUID NOT NULL,
    full_name             VARCHAR(120) NOT NULL,
    designation           VARCHAR(120) NOT NULL,
    signature_storage_key TEXT,
    signature_uploaded_at TIMESTAMPTZ,
    is_default            BOOLEAN NOT NULL DEFAULT FALSE,
    archived_at           TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_signatory_names_nonempty CHECK (LENGTH(TRIM(full_name)) > 0 AND LENGTH(TRIM(designation)) > 0)
);
CREATE UNIQUE INDEX idx_signatory_default_unique ON tenant_template.certificate_signatories (tenant_id) WHERE archived_at IS NULL AND is_default = TRUE;
CREATE INDEX idx_signatory_active ON tenant_template.certificate_signatories (tenant_id) WHERE archived_at IS NULL;

CREATE TABLE tenant_template.certificate_templates (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id            UUID NOT NULL UNIQUE,
    title                VARCHAR(120) NOT NULL DEFAULT 'Certificate of Completion',
    subtitle             VARCHAR(200) DEFAULT 'for successfully completing',
    secondary_line       VARCHAR(200),
    default_signatory_id UUID REFERENCES tenant_template.certificate_signatories(id) ON DELETE SET NULL,
    logo_storage_key     TEXT,
    logo_url             TEXT,
    primary_color_hex    VARCHAR(7) NOT NULL DEFAULT '#0F172A',
    version              INTEGER NOT NULL DEFAULT 1,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_tmpl_title_nonempty CHECK (LENGTH(TRIM(title)) > 0),
    CONSTRAINT chk_tmpl_color CHECK (primary_color_hex ~ '^#[0-9A-Fa-f]{6}$')
);

-- Additive M6 columns on the M4 certificates + M3 courses tables.
ALTER TABLE tenant_template.certificates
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
CREATE UNIQUE INDEX idx_certificates_cert_id_text ON tenant_template.certificates (certificate_id_text) WHERE certificate_id_text IS NOT NULL;

ALTER TABLE tenant_template.courses
    ADD COLUMN IF NOT EXISTS issues_certificate BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS certificate_template_override_title VARCHAR(120),
    ADD COLUMN IF NOT EXISTS certificate_template_override_subtitle VARCHAR(200),
    ADD COLUMN IF NOT EXISTS certificate_signatory_override_id UUID REFERENCES tenant_template.certificate_signatories(id) ON DELETE SET NULL;



-- =============================================================================
--
--  PART 3: FTS TRIGGERS AND HELPER FUNCTIONS
--  Search vector maintenance for users, courses, cohorts, departments.
--
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 3.1 USER SEARCH VECTOR  §30.1 admin search by name, designation
-- Email is deliberately absent: it is stored encrypted, so it cannot be
-- tokenised. Admin search matches an exact address via email_hash instead.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tenant_template.update_user_search_vector() RETURNS trigger AS $$
BEGIN
    NEW.search_vector :=
        setweight(to_tsvector('english', COALESCE(NEW.name, '')), 'A') ||
        setweight(to_tsvector('english', COALESCE(NEW.designation, '')), 'C') ||
        setweight(to_tsvector('english', COALESCE(NEW.employee_id, '')), 'D');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_search_vector
    BEFORE INSERT OR UPDATE OF name, designation, employee_id
    ON tenant_template.users
    FOR EACH ROW
    EXECUTE FUNCTION tenant_template.update_user_search_vector();


-- -----------------------------------------------------------------------------
-- 3.2 COURSE SEARCH VECTOR  §30.1 search by title, description
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tenant_template.update_course_search_vector() RETURNS trigger AS $$
BEGIN
    NEW.search_vector :=
        setweight(to_tsvector('english', COALESCE(NEW.title, '')), 'A') ||
        setweight(to_tsvector('english', COALESCE(NEW.short_description, '')), 'B') ||
        setweight(to_tsvector('english', COALESCE(
            regexp_replace(COALESCE(NEW.full_description, ''), '<[^>]+>', ' ', 'g')
        , '')), 'C');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_courses_search_vector
    BEFORE INSERT OR UPDATE OF title, short_description, full_description
    ON tenant_template.courses
    FOR EACH ROW
    EXECUTE FUNCTION tenant_template.update_course_search_vector();


-- -----------------------------------------------------------------------------
-- 3.3 COHORT SEARCH VECTOR  §30.1
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tenant_template.update_cohort_search_vector() RETURNS trigger AS $$
BEGIN
    NEW.search_vector :=
        setweight(to_tsvector('english', COALESCE(NEW.name, '')), 'A') ||
        setweight(to_tsvector('english', COALESCE(NEW.description, '')), 'C');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cohorts_search_vector
    BEFORE INSERT OR UPDATE OF name, description
    ON tenant_template.cohorts
    FOR EACH ROW
    EXECUTE FUNCTION tenant_template.update_cohort_search_vector();


-- -----------------------------------------------------------------------------
-- 3.4 DEPARTMENT SEARCH VECTOR  §30.1
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tenant_template.update_department_search_vector() RETURNS trigger AS $$
BEGIN
    NEW.search_vector :=
        setweight(to_tsvector('english', COALESCE(NEW.name, '')), 'A') ||
        setweight(to_tsvector('english', COALESCE(NEW.short_code, '')), 'B') ||
        setweight(to_tsvector('english', COALESCE(NEW.description, '')), 'C');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_departments_search_vector
    BEFORE INSERT OR UPDATE OF name, short_code, description
    ON tenant_template.departments
    FOR EACH ROW
    EXECUTE FUNCTION tenant_template.update_department_search_vector();


-- -----------------------------------------------------------------------------
-- 3.5 PREFIX TSQUERY HELPER  §30.2 typo-tolerant prefix matching
-- Converts "Hari Pat" → "Hari:* & Pat:*" so live-as-you-type search works.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tenant_template.to_prefix_tsquery(search_text text) RETURNS tsquery AS $$
DECLARE
    words text[];
    query_parts text[];
    word text;
BEGIN
    words := regexp_split_to_array(trim(search_text), '\s+');
    query_parts := '{}';
    FOREACH word IN ARRAY words LOOP
        IF length(word) >= 2 THEN
            query_parts := array_append(query_parts, word || ':*');
        END IF;
    END LOOP;
    IF array_length(query_parts, 1) IS NULL THEN
        RETURN ''::tsquery;
    END IF;
    RETURN to_tsquery('english', array_to_string(query_parts, ' & '));
END;
$$ LANGUAGE plpgsql IMMUTABLE;


-- -----------------------------------------------------------------------------
-- 3.6 UPDATED_AT TRIGGER HELPER (optional convenience)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tenant_template.set_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- Apply selectively in code or migrations; not auto-applied to every table to keep
-- update intent explicit at the application layer.


-- =============================================================================
--
