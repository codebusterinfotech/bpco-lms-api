"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CoursesService = void 0;
exports.retentionDays = retentionDays;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const audit_service_1 = require("../../../common/services/audit.service");
const keep_updated_at_1 = require("../../../common/keep-updated-at");
const tiptap_sanitizer_service_1 = require("../../../common/services/tiptap-sanitizer.service");
const upload_limits_1 = require("../../../common/upload-limits");
const image_optimise_1 = require("../../../common/image-optimise");
const upload_limits_service_1 = require("../../workspace/upload-limits.service");
const media_url_1 = require("../../../common/media-url");
const course_entity_1 = require("../../../entities/tenant/course.entity");
const course_category_entity_1 = require("../../../entities/tenant/course-category.entity");
const course_collaborator_entity_1 = require("../../../entities/tenant/course-collaborator.entity");
const course_module_entity_1 = require("../../../entities/tenant/course-module.entity");
const lesson_entity_1 = require("../../../entities/tenant/lesson.entity");
const user_entity_1 = require("../../../entities/tenant/user.entity");
const user_role_entity_1 = require("../../../entities/tenant/user-role.entity");
const slug_service_1 = require("./slug.service");
const publish_validator_service_1 = require("./publish-validator.service");
const course_storage_1 = require("./course-storage");
const required_lessons_1 = require("./required-lessons");
const media_length_1 = require("../media-length");
const certificate_retry_service_1 = require("../../certificates/certificate-retry.service");
const workspace_limits_service_1 = require("../../workspace/workspace-limits.service");
const workspace_time_zone_1 = require("../../../common/workspace-time-zone");
const course_dto_1 = require("../dto/course.dto");
const audience_sync_service_1 = require("../../enrolments/audience-sync.service");
const COURSE_DESCRIPTION_MAX_BYTES = 20480;
const COLLABORATOR_FIELDS = new Set(['title', 'short_description', 'full_description', 'cover_image_url', 'thumbnail_url']);
const ADMIN_ONLY_FIELDS = new Set([
    'certificate_template_override_title',
    'certificate_template_override_subtitle',
    'certificate_signatory_override_id',
    'signatory_name_override',
    'signatory_title_override',
    'signatory_image_url_override',
]);
function cdnUrl(storageKey) {
    if ((0, media_url_1.mediaKeyOf)(storageKey))
        return (0, media_url_1.servedMediaUrl)(storageKey);
    if (storageKey && /^(https?:|data:)/i.test(storageKey))
        return storageKey;
    if (!storageKey)
        return null;
    if (/^https?:\/\//i.test(storageKey))
        return storageKey;
    const host = process.env.BUNNY_CDN_HOSTNAME;
    return host ? `https://${host}/${storageKey}` : storageKey;
}
const USER_REF_SELECT = { id: true, name: true, email: true, avatarUrl: true };
let CoursesService = class CoursesService {
    slug;
    audit;
    sanitizer;
    tenantDb;
    publishValidator;
    certRetry;
    limits;
    uploadLimits;
    audience;
    constructor(slug, audit, sanitizer, tenantDb, publishValidator, certRetry, limits, uploadLimits, audience) {
        this.slug = slug;
        this.audit = audit;
        this.sanitizer = sanitizer;
        this.tenantDb = tenantDb;
        this.publishValidator = publishValidator;
        this.certRetry = certRetry;
        this.limits = limits;
        this.uploadLimits = uploadLimits;
        this.audience = audience;
    }
    async list(query, user) {
        const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 100);
        const isAdmin = user.roles.includes('tenant_admin');
        const sort = query.sort ?? 'created_at_desc';
        const cursor = query.cursor ? this.decodeCursor(query.cursor) : null;
        return this.tenantDb.runInTenant(async (m) => {
            const qb = m.getRepository(course_entity_1.Course).createQueryBuilder('c');
            if (query.status && query.status !== 'all')
                qb.andWhere('c.status = :status', { status: query.status });
            if (query.category_id)
                qb.andWhere('c.categoryId = :categoryId', { categoryId: query.category_id });
            if (isAdmin) {
                if (query.owner_id)
                    qb.andWhere('c.ownerId = :ownerId', { ownerId: query.owner_id });
            }
            else {
                qb.andWhere(new typeorm_1.Brackets((b) => {
                    b.where('c.ownerId = :uid', { uid: user.sub }).orWhere('EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id = c.id AND cc.user_id = :uid)', { uid: user.sub });
                }));
            }
            this.applyOrderAndKeyset(qb, sort, cursor);
            qb.take(limit + 1);
            const rows = await qb.getMany();
            const hasMore = rows.length > limit;
            const page = rows.slice(0, limit);
            const owners = await this.userRefMap(m, page.map((c) => c.ownerId));
            const categories = await this.categoryMap(m, page.map((c) => c.categoryId).filter((x) => !!x));
            const collabCounts = await this.collaboratorCounts(m, page.map((c) => c.id));
            const holders = await this.learnersWithCourse(m, page.map((c) => c.id));
            return {
                items: page.map((c) => ({
                    id: c.id,
                    title: c.title,
                    slug: c.slug,
                    cover_image_url: cdnUrl(c.coverImageStorageKey),
                    thumbnail_url: cdnUrl(c.thumbnailStorageKey),
                    short_description: c.shortDescription,
                    status: c.status,
                    category: c.categoryId
                        ? { id: c.categoryId, name: categories.get(c.categoryId) ?? null }
                        : null,
                    owner: owners.get(c.ownerId) ?? null,
                    collaborator_count: collabCounts.get(c.id) ?? 0,
                    module_count: c.moduleCount,
                    lesson_count: c.lessonCount,
                    enrolment_count: c.enrolmentCount,
                    learners_with_course: holders.get(c.id) ?? 0,
                    storage_bytes: Number(c.storageBytes),
                    sort_order: c.sortOrder,
                    published_at: iso(c.publishedAt),
                    archived_at: iso(c.archivedAt),
                    created_at: iso(c.createdAt),
                    updated_at: iso(c.updatedAt),
                })),
                page: {
                    next_cursor: hasMore ? this.encodeCursor(sort, page[page.length - 1]) : null,
                    has_more: hasMore,
                },
            };
        });
    }
    async reorderCourses(orderedIds, user) {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(course_entity_1.Course);
            const before = await this.courseOrder(m);
            if (user.roles.includes('tenant_admin')) {
                const existing = new Set((await repo.find({ select: { id: true } })).map((r) => r.id));
                let order = 0;
                for (const id of orderedIds) {
                    if (existing.has(id))
                        await repo.update({ id }, { sortOrder: order++, updatedAt: keep_updated_at_1.KEEP_UPDATED_AT });
                }
                await this.logReorder(m, before, 'all courses');
                return { ok: true };
            }
            const mine = await repo
                .createQueryBuilder('c')
                .select(['c.id', 'c.sortOrder'])
                .where('c.ownerId = :uid', { uid: user.sub })
                .orWhere('EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id = c.id AND cc.user_id = :uid)', { uid: user.sub })
                .getMany();
            const allowed = new Set(mine.map((c) => c.id));
            const ids = [...new Set(orderedIds)].filter((id) => allowed.has(id));
            const moving = new Set(ids);
            const slots = mine.filter((c) => moving.has(c.id)).map((c) => c.sortOrder).sort((a, b) => a - b);
            for (let i = 0; i < ids.length; i++)
                await repo.update({ id: ids[i] }, { sortOrder: slots[i], updatedAt: keep_updated_at_1.KEEP_UPDATED_AT });
            await this.logReorder(m, before, 'own courses');
            return { ok: true };
        });
    }
    async courseOrder(m) {
        const rows = await m.query(`SELECT title FROM courses WHERE deleted_at IS NULL ORDER BY sort_order, id`);
        return rows.map((r) => r.title);
    }
    async logReorder(m, before, scope) {
        const after = await this.courseOrder(m);
        if (JSON.stringify(before) === JSON.stringify(after))
            return;
        const MAX = 100;
        const list = (t) => t.slice(0, MAX).map((title, i) => `${i + 1}. ${title}`).join(', ') + (t.length > MAX ? ` and ${t.length - MAX} more` : '');
        await this.audit.logWith(m, {
            action: 'courses.reordered',
            category: 'course',
            entityLabel: 'Course order',
            before: { order: list(before) },
            after: { order: list(after) },
            details: { reordered: scope },
        });
    }
    applyOrderAndKeyset(qb, sort, cursor) {
        if (sort === 'sort_order_asc') {
            qb.orderBy('c.sortOrder', 'ASC').addOrderBy('c.id', 'ASC');
            if (cursor)
                qb.andWhere(new typeorm_1.Brackets((b) => {
                    b.where('c.sortOrder > :cv', { cv: Number(cursor.v) }).orWhere(new typeorm_1.Brackets((b2) => b2
                        .where('c.sortOrder = :cv', { cv: Number(cursor.v) })
                        .andWhere('c.id > :cid', { cid: cursor.id })));
                }));
            return;
        }
        if (sort === 'title_asc') {
            qb.orderBy('c.title', 'ASC').addOrderBy('c.id', 'ASC');
            if (cursor)
                qb.andWhere(new typeorm_1.Brackets((b) => {
                    b.where('c.title > :cv', { cv: cursor.v }).orWhere(new typeorm_1.Brackets((b2) => b2
                        .where('c.title = :cv', { cv: cursor.v })
                        .andWhere('c.id > :cid', { cid: cursor.id })));
                }));
            return;
        }
        const col = sort === 'updated_at_desc' ? 'updatedAt' : 'createdAt';
        qb.orderBy(`c.${col}`, 'DESC').addOrderBy('c.id', 'DESC');
        if (cursor) {
            const cv = new Date(cursor.v);
            qb.andWhere(new typeorm_1.Brackets((b) => {
                b.where(`c.${col} < :cv`, { cv }).orWhere(new typeorm_1.Brackets((b2) => b2.where(`c.${col} = :cv`, { cv }).andWhere('c.id < :cid', { cid: cursor.id })));
            }));
        }
    }
    encodeCursor(sort, c) {
        const v = sort === 'title_asc'
            ? c.title
            : sort === 'updated_at_desc'
                ? iso(c.updatedAt)
                : sort === 'sort_order_asc'
                    ? String(c.sortOrder)
                    : iso(c.createdAt);
        return Buffer.from(JSON.stringify({ v, id: c.id })).toString('base64url');
    }
    decodeCursor(cursor) {
        try {
            return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
        }
        catch {
            return null;
        }
    }
    async create(dto, user) {
        const id = await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(course_entity_1.Course);
            await this.assertCategoryExists(m, dto.category_id);
            let slug;
            if (dto.slug !== undefined && dto.slug.trim()) {
                slug = this.slug.slugify(dto.slug);
                if (!(await this.slug.isAvailable(m, slug)))
                    throw new common_1.ConflictException({
                        error: { code: 'slug_taken', message: 'That slug is already in use. Try another.' },
                    });
            }
            else {
                slug = await this.slug.generateUnique(m, dto.title);
            }
            const saved = await repo.save(repo.create({
                title: dto.title,
                slug,
                shortDescription: dto.short_description,
                categoryId: dto.category_id ?? null,
                status: 'draft',
                dripMode: 'free',
                ownerId: user.sub,
                createdBy: user.sub,
            }));
            await this.audit.logWith(m, {
                action: 'course.created',
                category: 'course',
                entityType: 'course',
                entityId: saved.id,
                entityLabel: dto.title,
                after: { title: dto.title, slug },
            });
            return saved.id;
        });
        return this.get(id);
    }
    async get(courseId) {
        return this.tenantDb.runInTenant((m) => this.buildDetail(m, courseId));
    }
    async tree(courseId) {
        return this.tenantDb.runInTenant(async (m) => {
            const course = await this.buildDetail(m, courseId);
            const mods = await m
                .getRepository(course_module_entity_1.CourseModule)
                .find({ where: { courseId }, order: { sortOrder: 'ASC' } });
            const lessons = await m.getRepository(lesson_entity_1.Lesson).find({
                where: { courseId },
                order: { sortOrder: 'ASC' },
                select: {
                    id: true,
                    moduleId: true,
                    contentType: true,
                    title: true,
                    sortOrder: true,
                    estimatedDurationMinutes: true,
                    isRequired: true,
                    unlockOffsetDays: true,
                    unlockDate: true,
                },
            });
            const lengths = await (0, media_length_1.mediaLengths)(m, lessons.map((l) => l.id));
            const byModule = new Map();
            for (const l of lessons) {
                const list = byModule.get(l.moduleId) ?? [];
                list.push(l);
                byModule.set(l.moduleId, list);
            }
            const tz = await (0, workspace_time_zone_1.workspaceTimeZone)(m);
            return {
                course,
                workspace_time_zone: tz,
                modules: mods.map((mod) => ({
                    id: mod.id,
                    title: mod.title,
                    sort_order: mod.sortOrder,
                    unlock_offset_days: mod.unlockOffsetDays,
                    unlock_date: mod.unlockDate ?? null,
                    lessons: (byModule.get(mod.id) ?? []).map((l) => ({
                        id: l.id,
                        content_type: l.contentType,
                        title: l.title,
                        sort_order: l.sortOrder,
                        estimated_duration_minutes: l.estimatedDurationMinutes,
                        media_duration_seconds: lengths.get(l.id) ?? null,
                        is_required: l.isRequired,
                        unlock_offset_days: l.unlockOffsetDays,
                        unlock_date: l.unlockDate ?? null,
                    })),
                })),
            };
        });
    }
    async buildDetail(m, courseId) {
        const c = await m.getRepository(course_entity_1.Course).findOne({ where: { id: courseId } });
        if (!c)
            throw this.notFound();
        const owner = (await this.userRefMap(m, [c.ownerId])).get(c.ownerId) ?? null;
        const categoryName = c.categoryId
            ? ((await this.categoryMap(m, [c.categoryId])).get(c.categoryId) ?? null)
            : null;
        const collaborators = await this.fetchCollaborators(m, courseId);
        const [{ n: enrolmentCount }] = await m.query(`SELECT COUNT(*)::int n FROM enrolments WHERE course_id = $1`, [courseId]);
        const completedWithoutCertificate = c.issuesCertificate ? 0 : (await this.completedWithoutCertificate(m, courseId)).length;
        const audienceDesignations = await m.query(`SELECT designation_id FROM course_designations WHERE course_id = $1 ORDER BY designation_id`, [courseId]);
        return {
            id: c.id,
            title: c.title,
            slug: c.slug,
            cover_image_url: cdnUrl(c.coverImageStorageKey),
            thumbnail_url: cdnUrl(c.thumbnailStorageKey),
            short_description: c.shortDescription,
            full_description: c.fullDescription,
            category: c.categoryId ? { id: c.categoryId, name: categoryName } : null,
            status: c.status,
            enrolment_count: enrolmentCount,
            estimated_duration_minutes: c.estimatedDurationMinutes,
            default_due_date_offset_days: c.defaultDueDateOffsetDays,
            validity_period_days: c.validityPeriodDays,
            re_enrolment_policy: c.reEnrolmentPolicy,
            closed_access: c.closedAccess,
            audience_designation_ids: audienceDesignations.map((r) => r.designation_id),
            audience_genders: course_dto_1.AUDIENCE_GENDERS.filter((g) => (c.audienceGenders ?? []).includes(g)),
            drip_mode: c.dripMode,
            schedule_granularity: c.scheduleGranularity,
            schedule_date_mode: c.scheduleDateMode,
            issues_certificate: c.issuesCertificate,
            completed_without_certificate_count: completedWithoutCertificate,
            certificate_template_override_title: c.certificateTemplateOverrideTitle,
            certificate_template_override_subtitle: c.certificateTemplateOverrideSubtitle,
            certificate_signatory_override_id: c.certificateSignatoryOverrideId,
            signatory_name_override: c.signatoryNameOverride,
            signatory_title_override: c.signatoryTitleOverride,
            signatory_image_url_override: c.signatoryImageUrlOverride,
            learning_objectives: [],
            completion_rule: null,
            owner,
            collaborators,
            module_count: c.moduleCount,
            lesson_count: c.lessonCount,
            storage_bytes: Number(c.storageBytes),
            published_at: iso(c.publishedAt),
            archived_at: iso(c.archivedAt),
            created_at: iso(c.createdAt),
            updated_at: iso(c.updatedAt),
        };
    }
    async update(courseId, dto, role = 'admin') {
        const sent = Object.keys(dto).filter((k) => dto[k] !== undefined);
        if (role === 'collaborator' && sent.some((k) => !COLLABORATOR_FIELDS.has(k)))
            throw new common_1.ForbiddenException({
                error: { code: 'course_owner_only', message: 'Only the course owner or a workspace admin can change these settings.' },
            });
        if (role !== 'admin' && sent.some((k) => ADMIN_ONLY_FIELDS.has(k)))
            throw new common_1.ForbiddenException({
                error: {
                    code: 'certificate_override_admin_only',
                    message: "Only a workspace admin can set the certificate's custom title, subtitle or signatory.",
                },
            });
        const imageMax = await this.uploadLimits.bytes('courseImage');
        (0, upload_limits_1.assertDataUrlWithin)(dto.cover_image_url, imageMax, 'The cover image');
        (0, upload_limits_1.assertDataUrlWithin)(dto.thumbnail_url, imageMax, 'The thumbnail');
        const cover = await (0, image_optimise_1.optimiseImageDataUrl)(dto.cover_image_url, 'courseCover');
        const thumbnail = await (0, image_optimise_1.optimiseImageDataUrl)(dto.thumbnail_url, 'squareThumb');
        let audienceChange;
        await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(course_entity_1.Course);
            const course = await this.loadForMutation(m, courseId);
            const patch = {};
            if (dto.slug !== undefined) {
                if (course.status !== 'draft')
                    throw new common_1.ConflictException({
                        error: { code: 'slug_locked', message: 'Slug is locked after publish.' },
                    });
                const slug = this.slug.slugify(dto.slug);
                if (!(await this.slug.isAvailable(m, slug, courseId)))
                    throw new common_1.ConflictException({
                        error: { code: 'slug_taken', message: 'That slug is already in use.' },
                    });
                patch.slug = slug;
            }
            if (dto.category_id !== undefined) {
                await this.assertCategoryExists(m, dto.category_id);
                patch.categoryId = dto.category_id;
            }
            if (dto.full_description !== undefined) {
                const clean = this.sanitizer.sanitize(dto.full_description, COURSE_DESCRIPTION_MAX_BYTES, 'description_too_large');
                patch.fullDescription = clean;
                patch.fullDescriptionPlain = this.sanitizer.toPlainText(clean);
            }
            const nextDrip = dto.drip_mode ?? course.dripMode;
            const nextGran = dto.schedule_granularity !== undefined
                ? dto.schedule_granularity
                : course.scheduleGranularity;
            const nextMode = dto.schedule_date_mode !== undefined
                ? dto.schedule_date_mode
                : course.scheduleDateMode;
            if (['scheduled', 'scheduled_and_sequential'].includes(nextDrip) &&
                (!nextGran || !nextMode)) {
                throw new common_1.ConflictException({
                    error: {
                        code: 'drip_config_inconsistent',
                        message: 'Scheduled drip needs schedule_granularity and schedule_date_mode.',
                    },
                });
            }
            const audienceIds = dto.audience_designation_ids === undefined ? undefined : [...dto.audience_designation_ids].sort((a, b) => a - b);
            if (audienceIds?.length) {
                const known = await m.query(`SELECT id FROM designations WHERE id = ANY($1::int[])`, [audienceIds]);
                const have = new Set(known.map((r) => r.id));
                if (audienceIds.some((id) => !have.has(id)))
                    throw new common_1.BadRequestException({
                        error: { code: 'unknown_designation', message: 'A designation you ticked is no longer in the list. Reload the page and try again.' },
                    });
            }
            if (dto.audience_genders !== undefined) {
                const sent = dto.audience_genders;
                patch.audienceGenders = course_dto_1.AUDIENCE_GENDERS.filter((g) => sent.includes(g));
            }
            const issueTo = dto.issues_certificate === true && course.issuesCertificate === false
                ? await this.completedWithoutCertificate(m, courseId)
                : [];
            if (issueTo.length && dto.issue_to_completed !== true)
                throw new common_1.ConflictException({
                    error: {
                        code: 'certificates_need_confirm',
                        message: `${issueTo.length} learner${issueTo.length === 1 ? '' : 's'} already completed this course. Confirm to issue their certificates.`,
                        count: issueTo.length,
                    },
                });
            if (dto.title !== undefined)
                patch.title = dto.title;
            if (dto.short_description !== undefined)
                patch.shortDescription = dto.short_description;
            if (dto.cover_image_url !== undefined)
                patch.coverImageStorageKey = cover ?? null;
            if (dto.thumbnail_url !== undefined)
                patch.thumbnailStorageKey = thumbnail ?? null;
            if (dto.estimated_duration_minutes !== undefined)
                patch.estimatedDurationMinutes = dto.estimated_duration_minutes;
            if (dto.default_due_date_offset_days !== undefined)
                patch.defaultDueDateOffsetDays = dto.default_due_date_offset_days;
            if (dto.validity_period_days !== undefined)
                patch.validityPeriodDays = dto.validity_period_days;
            if (dto.re_enrolment_policy !== undefined)
                patch.reEnrolmentPolicy = dto.re_enrolment_policy;
            if (dto.closed_access !== undefined)
                patch.closedAccess = dto.closed_access;
            if (dto.drip_mode !== undefined)
                patch.dripMode = dto.drip_mode;
            if (dto.schedule_granularity !== undefined)
                patch.scheduleGranularity = dto.schedule_granularity;
            if (dto.schedule_date_mode !== undefined)
                patch.scheduleDateMode = dto.schedule_date_mode;
            if (dto.signatory_name_override !== undefined)
                patch.signatoryNameOverride = dto.signatory_name_override;
            if (dto.signatory_title_override !== undefined)
                patch.signatoryTitleOverride = dto.signatory_title_override;
            if (dto.signatory_image_url_override !== undefined)
                patch.signatoryImageUrlOverride = dto.signatory_image_url_override;
            if (dto.issues_certificate !== undefined)
                patch.issuesCertificate = dto.issues_certificate;
            if (dto.certificate_template_override_title !== undefined)
                patch.certificateTemplateOverrideTitle = dto.certificate_template_override_title?.trim() || null;
            if (dto.certificate_template_override_subtitle !== undefined)
                patch.certificateTemplateOverrideSubtitle = dto.certificate_template_override_subtitle?.trim() || null;
            if (dto.certificate_signatory_override_id !== undefined)
                patch.certificateSignatoryOverrideId = dto.certificate_signatory_override_id || null;
            if (Object.keys(patch).length === 0 && audienceIds === undefined)
                return;
            const audienceSent = audienceIds !== undefined || patch.audienceGenders !== undefined;
            const ticks = audienceSent ? await this.audienceTicks(m, course, audienceIds, patch.audienceGenders) : undefined;
            if (Object.keys(patch).length)
                await repo.update({ id: courseId }, patch);
            if (audienceIds !== undefined) {
                await m.query(`DELETE FROM course_designations WHERE course_id = $1 AND NOT (designation_id = ANY($2::int[]))`, [courseId, audienceIds]);
                if (audienceIds.length)
                    await m.query(`INSERT INTO course_designations (course_id, designation_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING`, [courseId, audienceIds]);
                if (Object.keys(patch).length === 0)
                    await m.query(`UPDATE courses SET updated_at = now() WHERE id = $1`, [courseId]);
            }
            if (audienceSent)
                audienceChange = await this.audience.sync(m, { courseId }, ticks);
            if (issueTo.length) {
                await m.query(`INSERT INTO certificate_requests (enrolment_id, user_id, course_id, status, tries, first_waiting_at)
           SELECT e.id, e.user_id, e.course_id, 'waiting', 0, now() FROM enrolments e WHERE e.id = ANY($1)
           ON CONFLICT (enrolment_id) DO UPDATE SET status = 'waiting', reason = NULL, updated_at = now()
             WHERE certificate_requests.status <> 'issued'`, [issueTo]);
            }
            if (patch.fullDescription !== undefined || patch.coverImageStorageKey !== undefined
                || patch.thumbnailStorageKey !== undefined || patch.signatoryImageUrlOverride !== undefined) {
                await (0, course_storage_1.recomputeCourseStorage)(m, courseId);
            }
            await this.audit.logWith(m, {
                action: 'course.updated',
                category: 'course',
                entityType: 'course',
                entityId: courseId,
                entityLabel: dto.title ?? course.title,
                ...(issueTo.length ? { details: { certificates_issued_to_completed: issueTo.length } } : {}),
            });
        });
        if (dto.certificate_signatory_override_id !== undefined || dto.issues_certificate !== undefined)
            this.certRetry.kick();
        const saved = await this.get(courseId);
        return audienceChange ? { ...saved, audience_change: audienceChange } : saved;
    }
    async publishReadiness(courseId) {
        return this.tenantDb.runInTenant((m) => this.publishValidator.validate(m, courseId));
    }
    async publish(courseId) {
        const result = await this.tenantDb.runInTenant(async (m) => {
            const course = await this.loadForMutation(m, courseId);
            if (course.status !== 'draft')
                throw new common_1.ConflictException({
                    error: { code: 'course_not_draft', message: 'Only draft courses can be published.' },
                });
            const readiness = await this.publishValidator.validate(m, courseId);
            if (!readiness.ready) {
                throw new common_1.UnprocessableEntityException({
                    error: {
                        code: 'publish_validation_failed',
                        message: `Course has ${readiness.blocking_issues.length} issue(s) blocking publish.`,
                        details: { blocking_issues: readiness.blocking_issues },
                    },
                });
            }
            const publishedAt = new Date();
            await m.getRepository(course_entity_1.Course).update({ id: courseId }, { status: 'published', publishedAt });
            await this.audience.sync(m, { courseId });
            await this.audit.logWith(m, {
                action: 'course.published',
                category: 'course',
                entityType: 'course',
                entityId: courseId,
                entityLabel: course.title,
            });
            return { publishedAt, warnings: readiness.warnings };
        });
        return {
            id: courseId,
            status: 'published',
            published_at: iso(result.publishedAt),
            warnings: result.warnings,
        };
    }
    async archive(courseId, dto) {
        await this.tenantDb.runInTenant(async (m) => {
            const course = await this.loadForMutation(m, courseId);
            if (course.status === 'archived')
                throw new common_1.ConflictException({
                    error: { code: 'course_already_archived', message: 'Course is already archived.' },
                });
            await m
                .getRepository(course_entity_1.Course)
                .update({ id: courseId }, { status: 'archived', archivedAt: new Date() });
            await this.audit.logWith(m, {
                action: 'course.archived',
                category: 'course',
                entityType: 'course',
                entityId: courseId,
                entityLabel: course.title,
                details: dto.reason ? { reason: dto.reason } : undefined,
            });
        });
        return this.get(courseId);
    }
    async unarchive(courseId) {
        await this.tenantDb.runInTenant(async (m) => {
            const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: courseId } });
            if (!course)
                throw this.notFound();
            if (course.status !== 'archived')
                throw new common_1.ConflictException({
                    error: { code: 'course_not_archived', message: 'Only an archived course can be unarchived.' },
                });
            const status = course.publishedAt ? 'published' : 'draft';
            await m.getRepository(course_entity_1.Course).update({ id: courseId }, { status, archivedAt: null });
            await this.audience.sync(m, { courseId });
            await this.audit.logWith(m, {
                action: 'course.unarchived',
                category: 'course',
                entityType: 'course',
                entityId: courseId,
                entityLabel: course.title,
                after: { status },
            });
        });
        return this.get(courseId);
    }
    async remove(courseId, force = false, deletedBy = null) {
        await this.tenantDb.runInTenant(async (m) => {
            const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: courseId } });
            if (!course)
                throw this.notFound();
            const enrolments = (await this.learnersWithCourse(m, [courseId])).get(courseId) ?? 0;
            if (enrolments > 0 && !force) {
                throw new common_1.ConflictException({
                    error: {
                        code: 'course_has_enrolments',
                        message: `${enrolments} learner${enrolments === 1 ? ' has' : 's have'} this course in My Courses and will lose it.`,
                        details: { enrolment_count: enrolments, force_available: true },
                    },
                });
            }
            const deletedAt = new Date();
            await m.query(`UPDATE lessons SET deleted_at = $2 WHERE course_id = $1 AND deleted_at IS NULL`, [courseId, deletedAt]);
            await m.query(`UPDATE modules SET deleted_at = $2 WHERE course_id = $1 AND deleted_at IS NULL`, [courseId, deletedAt]);
            await m.query(`UPDATE courses SET deleted_at = $2, deleted_by = $3, files_purged_at = NULL,
                slug = LEFT(slug, 150 - 17) || '-deleted-' || LEFT(id::text, 8)
          WHERE id = $1`, [courseId, deletedAt, deletedBy]);
            await this.audit.logWith(m, {
                action: 'course.deleted',
                category: 'course',
                entityType: 'course',
                entityId: courseId,
                entityLabel: course.title,
                ...(enrolments > 0 ? { details: { forced: true, enrolment_count: enrolments } } : {}),
            });
        });
    }
    async listDeleted() {
        return this.tenantDb.runInTenant(async (m) => {
            const days = await retentionDays(m);
            const rows = await m.query(`SELECT c.id, c.title, c.deleted_at, c.files_purged_at, u.name AS deleted_by_name,
                (SELECT COUNT(*)::int FROM lessons l
                  WHERE l.course_id = c.id AND l.deleted_at = c.deleted_at) AS lesson_count
           FROM courses c
           LEFT JOIN users u ON u.id = c.deleted_by
          WHERE c.deleted_at IS NOT NULL
          ORDER BY c.deleted_at DESC`);
            return {
                retention_days: days,
                courses: rows.map((r) => ({
                    id: r.id,
                    title: r.title,
                    deleted_at: new Date(r.deleted_at).toISOString(),
                    lesson_count: Number(r.lesson_count),
                    deleted_by_name: r.deleted_by_name ?? null,
                    files_remove_on: new Date(new Date(r.deleted_at).getTime() + days * 86_400_000).toISOString(),
                    files_removed_at: r.files_purged_at ? new Date(r.files_purged_at).toISOString() : null,
                })),
            };
        });
    }
    async restore(courseId) {
        await this.tenantDb.runInTenant(async (m) => {
            const course = await m
                .getRepository(course_entity_1.Course)
                .findOne({ where: { id: courseId }, withDeleted: true });
            if (!course)
                throw this.notFound();
            if (!course.deletedAt)
                return;
            const [{ c: purged }] = await m.query(`SELECT COUNT(*)::int c
           FROM lessons l JOIN lesson_video v ON v.lesson_id = l.id
          WHERE l.course_id = $1 AND v.bunny_purged_at IS NOT NULL`, [courseId]);
            if (purged > 0) {
                throw new common_1.ConflictException({
                    error: {
                        code: 'course_videos_purged',
                        message: `This course cannot be restored: ${purged} of its videos were permanently deleted from storage after the retention period.`,
                    },
                });
            }
            const [{ purged_files }] = await m.query(`SELECT files_purged_at IS NOT NULL AS purged_files FROM courses WHERE id = $1`, [courseId]);
            if (purged_files) {
                throw new common_1.ConflictException({
                    error: { code: 'course_files_purged', message: 'This course cannot be restored: its files were removed from storage after the retention period.' },
                });
            }
            await this.assertRoomToRestore(m, Number(course.storageBytes) || 0);
            await m.query(`UPDATE lessons SET deleted_at = NULL WHERE course_id = $1 AND deleted_at = $2`, [courseId, course.deletedAt]);
            await m.query(`UPDATE modules SET deleted_at = NULL WHERE course_id = $1 AND deleted_at = $2`, [courseId, course.deletedAt]);
            await m.query(`UPDATE courses SET deleted_at = NULL WHERE id = $1`, [courseId]);
            await this.audit.logWith(m, {
                action: 'course.restored',
                category: 'course',
                entityType: 'course',
                entityId: courseId,
                entityLabel: course.title,
            });
        });
    }
    async assertRoomToRestore(m, bytes) {
        await (0, course_storage_1.assertRoomToRestore)(m, this.limits, bytes);
    }
    async reassignOwner(courseId, dto) {
        await this.tenantDb.runInTenant(async (m) => {
            const course = await this.loadForMutation(m, courseId);
            await this.assertAuthoringRole(m, dto.owner_id, 'target_user_not_authoring_role');
            await m.getRepository(course_entity_1.Course).update({ id: courseId }, { ownerId: dto.owner_id });
            await m.getRepository(course_collaborator_entity_1.CourseCollaborator).delete({ courseId, userId: dto.owner_id });
            await this.audit.logWith(m, {
                action: 'course.owner_reassigned',
                category: 'course',
                entityType: 'course',
                entityId: courseId,
                entityLabel: course.title,
                after: { owner_id: dto.owner_id },
            });
        });
        return this.get(courseId);
    }
    async listCollaborators(courseId) {
        return this.tenantDb.runInTenant(async (m) => {
            const course = await m
                .getRepository(course_entity_1.Course)
                .findOne({ where: { id: courseId }, select: { id: true, ownerId: true } });
            if (!course)
                throw this.notFound();
            const owner = (await this.userRefMap(m, [course.ownerId])).get(course.ownerId) ?? null;
            const collaborators = await this.fetchCollaborators(m, courseId, true);
            return { owner, collaborators };
        });
    }
    async addCollaborator(courseId, dto, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            const collabRepo = m.getRepository(course_collaborator_entity_1.CourseCollaborator);
            const course = await m
                .getRepository(course_entity_1.Course)
                .findOne({ where: { id: courseId }, select: { id: true, ownerId: true } });
            if (!course)
                throw this.notFound();
            if (course.ownerId === dto.user_id)
                throw new common_1.UnprocessableEntityException({
                    error: { code: 'user_is_owner', message: 'The owner cannot also be a collaborator.' },
                });
            await this.assertAuthoringRole(m, dto.user_id, 'user_not_authoring_role');
            const dupe = await collabRepo.findOne({
                where: { courseId, userId: dto.user_id },
            });
            if (dupe)
                throw new common_1.ConflictException({
                    error: { code: 'user_already_collaborator', message: 'Already a collaborator.' },
                });
            await collabRepo.save(collabRepo.create({ courseId, userId: dto.user_id, addedBy: actor.sub }));
            await this.audit.logWith(m, {
                action: 'course.collaborator_added',
                category: 'course',
                entityType: 'course',
                entityId: courseId,
                after: { user_id: dto.user_id },
            });
            return (await this.fetchCollaborators(m, courseId, true)).find((col) => col.id === dto.user_id);
        });
    }
    async removeCollaborator(courseId, userId) {
        await this.tenantDb.runInTenant(async (m) => {
            const result = await m
                .getRepository(course_collaborator_entity_1.CourseCollaborator)
                .delete({ courseId, userId });
            if (result.affected && result.affected > 0) {
                await this.audit.logWith(m, {
                    action: 'course.collaborator_removed',
                    category: 'course',
                    entityType: 'course',
                    entityId: courseId,
                    before: { user_id: userId },
                });
            }
        });
    }
    async destructiveImpact(courseId, dto) {
        const none = {
            affected_learners: 0,
            affected_enrolments: 0,
            affected_certificates: 0,
            learners_with_progress: 0,
            would_complete: 0,
            can_delete: true,
            blocked_reason: null,
            warning_message: '',
        };
        if (dto.action !== 'delete_lesson' && dto.action !== 'delete_module')
            return none;
        return this.tenantDb.runInTenant(async (m) => {
            const isModule = dto.action === 'delete_module';
            const owner = await m.query(isModule
                ? `SELECT id FROM modules WHERE id = $1 AND course_id = $2 AND deleted_at IS NULL`
                : `SELECT id FROM lessons WHERE id = $1 AND course_id = $2 AND deleted_at IS NULL`, [dto.target_id, courseId]);
            if (!owner.length)
                throw this.notFound();
            const targets = isModule
                ? (await m.query(`SELECT id FROM lessons WHERE module_id = $1 AND deleted_at IS NULL`, [dto.target_id])).map((r) => r.id)
                : [dto.target_id];
            const [{ rows, learners }] = await m.query(isModule
                ? `SELECT COUNT(*)::int AS rows, COUNT(DISTINCT e.user_id)::int AS learners
               FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id JOIN enrolments e ON e.id = lp.enrolment_id
              WHERE l.module_id = $1`
                : `SELECT COUNT(*)::int AS rows, COUNT(DISTINCT e.user_id)::int AS learners
               FROM lesson_progress lp JOIN enrolments e ON e.id = lp.enrolment_id
              WHERE lp.lesson_id = $1`, [dto.target_id]);
            let blocked = null;
            if (rows > 0 && isModule)
                blocked = 'module_has_learner_progress';
            if (rows > 0 && !isModule) {
                const [s] = await m.query(`SELECT allow_lesson_delete_with_progress AS v FROM tenant_settings LIMIT 1`);
                if (s?.v !== true)
                    blocked = 'lesson_has_learner_progress';
            }
            if (await (0, required_lessons_1.wouldLeaveNoRequiredLesson)(m, courseId, targets))
                blocked = 'last_required_lesson';
            const [{ n: wouldComplete }] = await m.query(`WITH remaining AS (
           SELECT id FROM lessons
            WHERE course_id = $1 AND deleted_at IS NULL AND is_required = true AND NOT (id = ANY($2::uuid[]))
         )
         SELECT COUNT(*)::int AS n FROM enrolments e
          WHERE e.course_id = $1 AND e.status = 'active'
            AND EXISTS (SELECT 1 FROM remaining)
            AND NOT EXISTS (
              SELECT 1 FROM remaining r
               WHERE NOT EXISTS (SELECT 1 FROM lesson_progress lp
                                  WHERE lp.enrolment_id = e.id AND lp.lesson_id = r.id AND lp.status = 'completed'))`, [courseId, targets]);
            const [{ n: active }] = await m.query(`SELECT COUNT(*)::int AS n FROM enrolments WHERE course_id = $1 AND status = 'active'`, [courseId]);
            return {
                ...none,
                retention_days: await retentionDays(m),
                affected_learners: learners,
                affected_enrolments: active,
                affected_certificates: blocked ? 0 : wouldComplete,
                learners_with_progress: learners,
                would_complete: blocked ? 0 : wouldComplete,
                can_delete: !blocked,
                blocked_reason: blocked,
            };
        });
    }
    async userRefMap(m, ids) {
        const unique = [...new Set(ids.filter((x) => !!x))];
        if (unique.length === 0)
            return new Map();
        const users = await m
            .getRepository(user_entity_1.User)
            .find({ where: { id: (0, typeorm_1.In)(unique) }, select: USER_REF_SELECT });
        return new Map(users.map((u) => [
            u.id,
            { id: u.id, name: u.name, email: u.email, avatar_url: u.avatarUrl ?? null },
        ]));
    }
    async categoryMap(m, ids) {
        const unique = [...new Set(ids)];
        if (unique.length === 0)
            return new Map();
        const cats = await m
            .getRepository(course_category_entity_1.CourseCategory)
            .find({ where: { id: (0, typeorm_1.In)(unique) }, select: { id: true, name: true } });
        return new Map(cats.map((c) => [c.id, c.name]));
    }
    async learnersWithCourse(m, courseIds) {
        if (!courseIds.length)
            return new Map();
        const rows = await m.query(`SELECT course_id, COUNT(DISTINCT user_id)::int n FROM enrolments
        WHERE course_id = ANY($1) AND status IN ('active', 'completed', 'expired')
        GROUP BY course_id`, [courseIds]);
        return new Map(rows.map((r) => [r.course_id, Number(r.n)]));
    }
    async collaboratorCounts(m, courseIds) {
        if (courseIds.length === 0)
            return new Map();
        const rows = await m
            .getRepository(course_collaborator_entity_1.CourseCollaborator)
            .createQueryBuilder('cc')
            .select('cc.courseId', 'course_id')
            .addSelect('COUNT(*)', 'count')
            .where('cc.courseId IN (:...ids)', { ids: courseIds })
            .groupBy('cc.courseId')
            .getRawMany();
        return new Map(rows.map((r) => [r.course_id, Number(r.count)]));
    }
    async fetchCollaborators(m, courseId, withMeta = false) {
        const collabs = await m
            .getRepository(course_collaborator_entity_1.CourseCollaborator)
            .find({ where: { courseId }, order: { addedAt: 'ASC' } });
        const users = await this.userRefMap(m, collabs.flatMap((c) => [c.userId, c.addedBy]));
        return collabs.map((c) => {
            const ref = users.get(c.userId);
            const base = {
                id: c.userId,
                name: ref?.name ?? null,
                email: ref?.email ?? null,
                avatar_url: ref?.avatar_url ?? null,
            };
            if (withMeta) {
                base.added_at = iso(c.addedAt);
                base.added_by = users.get(c.addedBy) ?? null;
            }
            return base;
        });
    }
    async completedWithoutCertificate(m, courseId) {
        const [t] = await m.query(`SELECT certificates_enabled FROM public.tenants WHERE schema_name = current_schema()`);
        if (t && t.certificates_enabled === false)
            return [];
        const rows = await m.query(`SELECT e.id FROM enrolments e
        WHERE e.course_id = $1 AND e.status = 'completed'
          AND (e.expires_at IS NULL OR e.expires_at > now())
          AND NOT EXISTS (SELECT 1 FROM certificates x WHERE x.enrolment_id = e.id)`, [courseId]);
        return rows.map((r) => r.id);
    }
    async audienceTicks(m, course, ids, genders) {
        const ticks = { ticked: [], unticked: [] };
        if (genders) {
            const had = course.audienceGenders ?? [];
            const label = (g) => (g === 'male' ? 'Male' : 'Female');
            ticks.ticked.push(...genders.filter((g) => !had.includes(g)).map(label));
            ticks.unticked.push(...had.filter((g) => !genders.includes(g)).map(label));
        }
        if (ids) {
            const rows = await m.query(`SELECT d.name, cd.course_id IS NOT NULL AS had, d.id = ANY($2::int[]) AS has
           FROM designations d LEFT JOIN course_designations cd ON cd.designation_id = d.id AND cd.course_id = $1
          ORDER BY d.hierarchy, d.id`, [course.id, ids]);
            ticks.ticked.push(...rows.filter((r) => r.has && !r.had).map((r) => r.name));
            ticks.unticked.push(...rows.filter((r) => r.had && !r.has).map((r) => r.name));
        }
        return ticks;
    }
    async loadForMutation(m, courseId) {
        const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: courseId } });
        if (!course)
            throw this.notFound();
        if (course.status === 'archived')
            throw new common_1.GoneException({
                error: { code: 'course_archived', message: 'Archived courses are read-only.' },
            });
        return course;
    }
    async assertCategoryExists(m, id) {
        const found = await m
            .getRepository(course_category_entity_1.CourseCategory)
            .findOne({ where: { id }, select: { id: true } });
        if (!found)
            throw new common_1.NotFoundException({
                error: { code: 'category_not_found', message: 'Category not found.' },
            });
    }
    async assertAuthoringRole(m, userId, code) {
        const user = await m.getRepository(user_entity_1.User).findOne({ where: { id: userId }, select: { id: true } });
        if (!user)
            throw new common_1.NotFoundException({ error: { code: 'user_not_found', message: 'User not found.' } });
        const roles = await m.getRepository(user_role_entity_1.UserRole).find({ where: { userId }, select: { role: true } });
        const ok = roles.some((r) => r.role === 'tenant_admin' || r.role === 'instructor');
        if (!ok)
            throw new common_1.UnprocessableEntityException({
                error: { code, message: 'User must be an Instructor or Workspace Admin.' },
            });
    }
    notFound() {
        return new common_1.NotFoundException({
            error: { code: 'course_not_found', message: 'Course not found.' },
        });
    }
};
exports.CoursesService = CoursesService;
exports.CoursesService = CoursesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [slug_service_1.SlugService,
        audit_service_1.AuditService,
        tiptap_sanitizer_service_1.TipTapSanitizerService,
        tenant_data_source_factory_1.TenantDataSourceService,
        publish_validator_service_1.PublishValidatorService,
        certificate_retry_service_1.CertificateRetryService,
        workspace_limits_service_1.WorkspaceLimitsService,
        upload_limits_service_1.UploadLimitsService,
        audience_sync_service_1.AudienceSyncService])
], CoursesService);
function iso(value) {
    return value ? new Date(value).toISOString() : null;
}
async function retentionDays(m) {
    const [row] = await m.query(`SELECT bunny_video_delete_after_days AS days FROM tenant_settings LIMIT 1`);
    return Number(row?.days) || 30;
}
//# sourceMappingURL=courses.service.js.map