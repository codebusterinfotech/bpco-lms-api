--  PART 4: SEED DATA
--  Inserted once during initial database setup (NOT per-tenant).
--
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 4.1 PLATFORM SETTINGS (singleton)
-- -----------------------------------------------------------------------------
INSERT INTO public.platform_settings (id) VALUES (uuid_generate_v4());


-- -----------------------------------------------------------------------------
-- 4.2 SYSTEM CONFIG: file size limits + tunables  §26.6
-- -----------------------------------------------------------------------------
INSERT INTO public.system_config (key, value, description) VALUES
('file_size_limit.video_bytes',            '2147483648',            'Max video file size (2 GB) LF83'),
('file_size_limit.audio_bytes',            '104857600',             'Max audio file size (100 MB) LF83'),
('file_size_limit.pdf_bytes',              '52428800',              'Max PDF size (50 MB) LF83'),
('file_size_limit.gallery_image_bytes',    '10485760',              'Max gallery or text-lesson image (10 MB) LF83'),
('file_size_limit.course_image_bytes',     '5242880',               'Max course cover / thumbnail (5 MB) LF83'),
('file_size_limit.lesson_thumbnail_bytes', '5242880',               'Max audio lesson poster (5 MB) LF83'),
('file_size_limit.tenant_logo_bytes',      '2097152',               'Max workspace logo (2 MB) LF83'),
('file_size_limit.signature_bytes',        '512000',                'Max certificate signature (500 KB) LF83'),
('file_size_limit.lesson_text_bytes',      '5242880',               'Max text lesson content (5 MB) LF83'),
('upload_limit.gallery_files_per_upload',  '20',                    'Images in one gallery upload (20) LF83'),
('session.access_token_ttl_seconds',      '3600',                  'JWT access token TTL §29.5 (1 hour)'),
('session.refresh_token_ttl_days',        '90',                    'Refresh token sliding window §29.5'),
('session.max_concurrent_per_user',       '3',                     '3-cap §29.2'),
('login.failed_attempts_lockout',         '5',                     'Failed login count before temp lock'),
('login.lockout_minutes',                 '15',                    'Temporary lockout duration'),
('quiz.max_attempt_limit',                '999',                   'Upper bound for quiz max_attempts'),
('storage.warn_threshold_pct',            '80',                    'Storage soft warning §26.7'),
('storage.warn_strong_threshold_pct',     '95',                    'Storage strong warning §26.7'),
('compliance.default_reminder_days',      '[7,2,0]',               'Default reminder schedule §17.2'),
('certificate.id_prefix',                 '"ELV"',                 'Certificate ID prefix §18.6'),
('notification.archive_after_days',       '90',                    'Auto-archive in-app notifications §23.3'),
('notification.hard_delete_after_months', '24',                    'Hard delete archived notifications §23.3'),
('audit.hot_retention_months',            '12',                    'Logs hot-queryable for 12mo §31.5'),
('audit.archive_after_months',            '12',                    'Move to archive after 12mo §31.5'),
('search.recent_searches_per_user',       '10',                    'Recent searches kept per user §30.2')
ON CONFLICT (key) DO NOTHING; -- LF83: the upload-limit migration may have added some keys first


-- -----------------------------------------------------------------------------
-- 4.3 PLANS (Starter, Growth, Enterprise)  §25.1, §26.5
-- -----------------------------------------------------------------------------
INSERT INTO public.plans (id, code, name, max_users, storage_gb, price_monthly_inr, price_yearly_inr, billing_path, features, is_active, is_public, sort_order) VALUES
(uuid_generate_v4(), 'starter',    'Starter',     50,    5,   4999.00,   49990.00, 'self_serve',    '{"google_oauth": true, "custom_branding": true, "priority_support": false}',  true, true, 1),
(uuid_generate_v4(), 'growth',     'Growth',      100,  15,   9999.00,   99990.00, 'self_serve',    '{"google_oauth": true, "custom_branding": true, "priority_support": true}',   true, true, 2),
(uuid_generate_v4(), 'enterprise', 'Enterprise',  0,     0,      0.00,       0.00, 'manual_invoice','{"google_oauth": true, "custom_branding": true, "priority_support": true, "custom_terms": true}', true, false, 3);


-- -----------------------------------------------------------------------------
-- 4.4 NOTIFICATION EVENT TYPES  §23.2 canonical 26-event catalog
-- -----------------------------------------------------------------------------
INSERT INTO public.notification_event_types (event_key, display_name, category, default_recipient, default_channels, is_mandatory, is_email_mandatory, sort_order) VALUES
-- Auth / account (email mandatory per §23.1)
('account_invite',          'Account created / invite',     'auth',         'user',                 '["email"]',                true,  true,  1),
('password_reset',          'Password reset',               'auth',         'user',                 '["email"]',                true,  true,  2),
-- Course lifecycle
('course_assigned',         'Course assigned',              'course',       'learner',              '["in_app"]',               false, false, 10),
('course_due_7d',           'Due in 7 days',                'course',       'learner',              '["in_app"]',               false, false, 11),
('course_due_2d',           'Due in 2 days',                'course',       'learner',              '["in_app"]',               false, false, 12),
('course_due_today',        'Due today',                    'course',       'learner',              '["in_app"]',               false, false, 13),
('course_overdue',          'Course overdue',               'course',       'learner_and_manager',  '["in_app"]',               false, false, 14),
('course_completed',        'Course completed',             'course',       'learner',              '["in_app"]',               false, false, 15),
('course_content_updated',  'Course content updated',       'course',       'enrolled_learners',    '["in_app"]',               false, false, 16),
-- Quiz
('quiz_passed',             'Quiz passed',                  'quiz',         'learner',              '["in_app"]',               false, false, 20),
('quiz_failed_retry',       'Quiz failed (retries left)',   'quiz',         'learner',              '["in_app"]',               false, false, 21),
('quiz_attempts_exhausted', 'Quiz attempts exhausted',      'quiz',         'learner_and_manager',  '["in_app"]',               false, false, 22),
-- Certificate
('certificate_issued',      'Certificate issued',           'certificate',  'learner',              '["in_app"]',               true,  false, 30),
('certificate_expiring_30d','Certificate expiring (30d)',   'certificate',  'learner',              '["in_app"]',               false, false, 31),
('certificate_expired',     'Certificate expired',          'certificate',  'learner',              '["in_app"]',               false, false, 32),
-- Manager
('team_member_overdue',     'Team member overdue',          'team',         'manager',              '["in_app"]',               false, false, 40),
('manager_weekly_digest',   'Manager weekly digest',        'team',         'manager',              '["in_app"]',               false, false, 41),
-- Tenant admin
('new_tenant_admin_added',  'New Tenant Admin added',       'tenant_config','all_tenant_admins',    '["in_app"]',               false, false, 50),
-- Storage (email mandatory per §23.1)
('storage_80pct',           'Storage 80% used',             'system',       'tenant_admin',         '["in_app","email"]',       false, true,  60),
('storage_95pct',           'Storage 95% used',             'system',       'tenant_admin',         '["in_app","email"]',       false, true,  61),
('storage_100pct',          'Storage 100% used',            'system',       'tenant_admin',         '["in_app","email"]',       false, true,  62),
-- Billing (email mandatory per §23.1)
('payment_success',         'Payment success',              'billing',      'tenant_admin',         '["email"]',                true,  true,  70),
('payment_failed',          'Payment failed',               'billing',      'tenant_admin',         '["in_app","email"]',       true,  true,  71),
('plan_changed',            'Plan changed',                 'billing',      'tenant_admin',         '["in_app","email"]',       true,  true,  72),
-- User / access
('role_changed',            'Role changed',                 'auth',         'affected_user',        '["in_app"]',               false, false, 80),
('account_locked',          'Account locked',               'auth',         'user_and_tenant_admin','["in_app"]',               true,  false, 81),
('account_deactivated',     'Account deactivated',          'auth',         'affected_user',        '["in_app"]',               false, false, 82),
-- Session
('session_evicted',         'Session evicted (3-cap)',      'session',      'affected_user',        '["in_app"]',               false, false, 90),
-- Suspicious login (§29.6)
('suspicious_login',        'New login from unusual location','auth',       'affected_user',        '["in_app"]',               false, false, 91);


-- -----------------------------------------------------------------------------
-- 4.5 NOTIFICATION TEMPLATES (email only — 4 mandatory + 3 storage warnings + 3 billing)
-- Bodies are empty placeholders; finalised by content team before launch.
-- -----------------------------------------------------------------------------
INSERT INTO public.notification_templates (template_key, subject, body_html, body_text, variables) VALUES
('account_invite',     'Welcome to {{tenantName}} — set your password', '', '', '["userName","tenantName","inviteUrl","invitedBy"]'),
('password_reset',     'Reset your password',                            '', '', '["userName","resetUrl","expiryMinutes"]'),
('storage_80pct',      '{{tenantName}}: Storage 80% full',               '', '', '["tenantName","usedGb","totalGb","upgradeUrl"]'),
('storage_95pct',      '{{tenantName}}: Storage 95% full',               '', '', '["tenantName","usedGb","totalGb","upgradeUrl"]'),
('storage_100pct',     '{{tenantName}}: Storage full — uploads blocked', '', '', '["tenantName","usedGb","totalGb","upgradeUrl"]'),
('payment_success',    'Payment received — invoice #{{invoiceNumber}}',  '', '', '["tenantName","invoiceNumber","amount","invoiceUrl"]'),
('payment_failed',     'Payment failed — action required',               '', '', '["tenantName","amount","retryDate","updatePaymentUrl"]'),
('plan_changed',       'Your ElevityHub plan has been updated',          '', '', '["tenantName","oldPlan","newPlan","effectiveDate"]');


-- =============================================================================
-- END OF SCHEMA
-- =============================================================================
--
-- Table count summary:
--   Public schema:  18 tables
--   Tenant schema:  45 tables (including audit_logs_archive)
--   Total:          63 tables
--
-- Modules covered:
--   PART 1 (Public)         — 18 tables for platform-wide concerns
--   MODULE 1  (Identity)    — users, user_roles, sessions, password_reset_tokens, failed_login_attempts
--   MODULE 2  (Org)         — departments, cohorts, cohort_members
--   MODULE 3  (Tenant Cfg)  — tenant_settings, tenant_notification_settings, tenant_onboarding, data_export_requests
--   MODULE 4  (Course Core) — course_categories, courses, course_collaborators, modules, lessons
--   MODULE 5  (Content)     — lesson_video, lesson_pdf, lesson_audio, lesson_text, lesson_image_gallery,
--                              lesson_gallery_images, lesson_youtube, lesson_external_link
--   MODULE 6  (Quiz)        — quizzes, quiz_questions, quiz_question_options, quiz_attempts, quiz_attempt_answers
--   MODULE 7  (Enrolment)   — enrolments, enrolment_intents
--   MODULE 8  (Progress)    — lesson_progress, module_progress, due_date_reminders
--   MODULE 9  (Certificates)— certificates
--   MODULE 10 (Notifications)— notifications, user_notification_preferences, email_logs
--   MODULE 11 (Storage)     — file_uploads, video_uploads, resumable_upload_jobs
--   MODULE 12 (Audit)       — audit_logs, audit_logs_archive
--   MODULE 13 (Search)      — search_logs (+ search_vector columns on indexed tables)
-- =============================================================================
