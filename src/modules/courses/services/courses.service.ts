// src/modules/courses/courses/courses.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Brackets, EntityManager, In } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { AuditService } from '../../../common/services/audit.service';
import { KEEP_UPDATED_AT } from '../../../common/keep-updated-at';
import { TipTapSanitizerService } from '../../../common/services/tiptap-sanitizer.service';
import { assertDataUrlWithin } from '../../../common/upload-limits';
import { optimiseImageDataUrl } from '../../../common/image-optimise';
import { UploadLimitsService } from '../../workspace/upload-limits.service';
import { mediaKeyOf, servedMediaUrl } from '../../../common/media-url';
import { Course } from '../../../entities/tenant/course.entity';
import { CourseCategory } from '../../../entities/tenant/course-category.entity';
import { CourseCollaborator } from '../../../entities/tenant/course-collaborator.entity';
import { CourseModule } from '../../../entities/tenant/course-module.entity';
import { Lesson } from '../../../entities/tenant/lesson.entity';
import { User } from '../../../entities/tenant/user.entity';
import { UserRole } from '../../../entities/tenant/user-role.entity';
import { SlugService } from './slug.service';
import { PublishValidatorService } from './publish-validator.service';
import { assertRoomToRestore, recomputeCourseStorage } from './course-storage';
import { wouldLeaveNoRequiredLesson } from './required-lessons';
import { mediaLengths } from '../media-length';
import { CourseRole } from '../../../common/decorators/course-access.decorator';
import { CertificateRetryService } from '../../certificates/certificate-retry.service';
import { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';
import { workspaceTimeZone } from '../../../common/workspace-time-zone';
import {
  AUDIENCE_GENDERS,
  AddCollaboratorDto,
  ArchiveCourseDto,
  CourseListQueryDto,
  CreateCourseDto,
  DestructiveImpactDto,
  ReassignOwnerDto,
  UpdateCourseDto,
} from '../dto/course.dto';
import { AudienceChange, AudienceSyncService, AudienceTicks } from '../../enrolments/audience-sync.service';

const COURSE_DESCRIPTION_MAX_BYTES = 20480; // scope §4 (20KB)

/**
 * OP188 (DEC-218 Q4, user 2026-12-05): the course fields a collaborator may change: the course
 * details on the builder's Content tab. Every other field is a setting (owner or admin only).
 */
const COLLABORATOR_FIELDS = new Set(['title', 'short_description', 'full_description', 'cover_image_url', 'thumbnail_url']);
/** OP188: the certificate's custom title, subtitle and signatory: workspace admins only (as on screen, LF3). */
const ADMIN_ONLY_FIELDS = new Set([
  'certificate_template_override_title',
  'certificate_template_override_subtitle',
  'certificate_signatory_override_id',
  'signatory_name_override',
  'signatory_title_override',
  'signatory_image_url_override',
]);

export interface AuthorRef {
  id: string;
  name: string;
  email: string;
  avatar_url: string | null;
}

interface AuthUser {
  sub: string;
  roles: string[];
}

function cdnUrl(storageKey: string | null): string | null {
  // A stored file: a signed CDN link, or the checked /media/ route (SEC61).
  if (mediaKeyOf(storageKey)) return servedMediaUrl(storageKey);
  if (storageKey && /^(https?:|data:)/i.test(storageKey)) return storageKey;
  if (!storageKey) return null;
  if (/^https?:\/\//i.test(storageKey)) return storageKey;
  const host = process.env.BUNNY_CDN_HOSTNAME;
  return host ? `https://${host}/${storageKey}` : storageKey;
}

const USER_REF_SELECT = { id: true, name: true, email: true, avatarUrl: true } as const;

@Injectable()
export class CoursesService {
  constructor(
    private readonly slug: SlugService,
    private readonly audit: AuditService,
    private readonly sanitizer: TipTapSanitizerService,
    private readonly tenantDb: TenantDataSourceService,
    private readonly publishValidator: PublishValidatorService,
    private readonly certRetry: CertificateRetryService,
    private readonly limits: WorkspaceLimitsService,
    private readonly uploadLimits: UploadLimitsService,
    private readonly audience: AudienceSyncService,
  ) {}

  // ---- list -----------------------------------------------------------------

  async list(query: CourseListQueryDto, user: AuthUser) {
    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 100);
    const isAdmin = user.roles.includes('tenant_admin');
    const sort = query.sort ?? 'created_at_desc';
    const cursor = query.cursor ? this.decodeCursor(query.cursor) : null;

    return this.tenantDb.runInTenant(async (m) => {
      const qb = m.getRepository(Course).createQueryBuilder('c');

      if (query.status && query.status !== 'all')
        qb.andWhere('c.status = :status', { status: query.status });
      if (query.category_id)
        qb.andWhere('c.categoryId = :categoryId', { categoryId: query.category_id });

      if (isAdmin) {
        if (query.owner_id) qb.andWhere('c.ownerId = :ownerId', { ownerId: query.owner_id });
      } else {
        qb.andWhere(
          new Brackets((b) => {
            b.where('c.ownerId = :uid', { uid: user.sub }).orWhere(
              'EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id = c.id AND cc.user_id = :uid)',
              { uid: user.sub },
            );
          }),
        );
      }

      this.applyOrderAndKeyset(qb, sort, cursor);
      qb.take(limit + 1);
      const rows = await qb.getMany();
      const hasMore = rows.length > limit;
      const page = rows.slice(0, limit);

      const owners = await this.userRefMap(
        m,
        page.map((c) => c.ownerId),
      );
      const categories = await this.categoryMap(
        m,
        page.map((c) => c.categoryId).filter((x): x is string => !!x),
      );
      const collabCounts = await this.collaboratorCounts(
        m,
        page.map((c) => c.id),
      );
      const holders = await this.learnersWithCourse(m, page.map((c) => c.id)); // OP198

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
          // OP198: who would lose the course if it were deleted (the delete box).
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

  /**
   * Persist a manual course order (drag-to-reorder). An admin orders every course:
   * 0..n-1 to the given ids. An instructor orders only the courses they own or
   * collaborate on (the ones their list shows), inside the positions those courses
   * already hold, so everyone else's courses keep their places (SEC62, DEC-78).
   */
  async reorderCourses(orderedIds: string[], user: { sub: string; roles: string[] }) {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Course);
      const before = await this.courseOrder(m);
      if (user.roles.includes('tenant_admin')) {
        const existing = new Set((await repo.find({ select: { id: true } })).map((r) => r.id));
        let order = 0;
        for (const id of orderedIds) {
          if (existing.has(id)) await repo.update({ id }, { sortOrder: order++, updatedAt: KEEP_UPDATED_AT });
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
      for (let i = 0; i < ids.length; i++) await repo.update({ id: ids[i] }, { sortOrder: slots[i], updatedAt: KEEP_UPDATED_AT });
      await this.logReorder(m, before, 'own courses');
      return { ok: true };
    });
  }

  /** Course titles in their list order (deleted ones left out), for the reorder audit row. */
  private async courseOrder(m: EntityManager): Promise<string[]> {
    const rows: Array<{ title: string }> = await m.query(`SELECT title FROM courses WHERE deleted_at IS NULL ORDER BY sort_order, id`);
    return rows.map((r) => r.title);
  }

  /** OP71 (from SEC62): who changed the course order, with the order before and after. */
  private async logReorder(m: EntityManager, before: string[], scope: 'all courses' | 'own courses'): Promise<void> {
    const after = await this.courseOrder(m);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const MAX = 100;
    const list = (t: string[]) => t.slice(0, MAX).map((title, i) => `${i + 1}. ${title}`).join(', ') + (t.length > MAX ? ` and ${t.length - MAX} more` : '');
    await this.audit.logWith(m, {
      action: 'courses.reordered',
      category: 'course',
      entityLabel: 'Course order',
      before: { order: list(before) },
      after: { order: list(after) },
      details: { reordered: scope },
    });
  }

  private applyOrderAndKeyset(
    qb: import('typeorm').SelectQueryBuilder<Course>,
    sort: string,
    cursor: { v: string; id: string } | null,
  ): void {
    if (sort === 'sort_order_asc') {
      qb.orderBy('c.sortOrder', 'ASC').addOrderBy('c.id', 'ASC');
      if (cursor)
        qb.andWhere(
          new Brackets((b) => {
            b.where('c.sortOrder > :cv', { cv: Number(cursor.v) }).orWhere(
              new Brackets((b2) =>
                b2
                  .where('c.sortOrder = :cv', { cv: Number(cursor.v) })
                  .andWhere('c.id > :cid', { cid: cursor.id }),
              ),
            );
          }),
        );
      return;
    }
    if (sort === 'title_asc') {
      qb.orderBy('c.title', 'ASC').addOrderBy('c.id', 'ASC');
      if (cursor)
        qb.andWhere(
          new Brackets((b) => {
            b.where('c.title > :cv', { cv: cursor.v }).orWhere(
              new Brackets((b2) =>
                b2
                  .where('c.title = :cv', { cv: cursor.v })
                  .andWhere('c.id > :cid', { cid: cursor.id }),
              ),
            );
          }),
        );
      return;
    }
    const col = sort === 'updated_at_desc' ? 'updatedAt' : 'createdAt';
    qb.orderBy(`c.${col}`, 'DESC').addOrderBy('c.id', 'DESC');
    if (cursor) {
      const cv = new Date(cursor.v);
      qb.andWhere(
        new Brackets((b) => {
          b.where(`c.${col} < :cv`, { cv }).orWhere(
            new Brackets((b2) =>
              b2.where(`c.${col} = :cv`, { cv }).andWhere('c.id < :cid', { cid: cursor.id }),
            ),
          );
        }),
      );
    }
  }

  private encodeCursor(sort: string, c: Course): string {
    const v =
      sort === 'title_asc'
        ? c.title
        : sort === 'updated_at_desc'
          ? iso(c.updatedAt)
          : sort === 'sort_order_asc'
            ? String(c.sortOrder)
            : iso(c.createdAt);
    return Buffer.from(JSON.stringify({ v, id: c.id })).toString('base64url');
  }

  private decodeCursor(cursor: string): { v: string; id: string } | null {
    try {
      return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
  }

  // ---- create ---------------------------------------------------------------

  async create(dto: CreateCourseDto, user: AuthUser) {
    const id = await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Course);
      await this.assertCategoryExists(m, dto.category_id); // LF82: required
      // LF43: a slug the admin chose is used as typed (cleaned) or refused when taken, never
      // quietly changed to "-2", so the dialog shows what is saved.
      let slug: string;
      if (dto.slug !== undefined && dto.slug.trim()) {
        slug = this.slug.slugify(dto.slug);
        if (!(await this.slug.isAvailable(m, slug)))
          throw new ConflictException({
            error: { code: 'slug_taken', message: 'That slug is already in use. Try another.' },
          });
      } else {
        slug = await this.slug.generateUnique(m, dto.title);
      }
      const saved = await repo.save(
        repo.create({
          title: dto.title,
          slug,
          shortDescription: dto.short_description,
          categoryId: dto.category_id ?? null,
          status: 'draft',
          dripMode: 'free',
          ownerId: user.sub,
          createdBy: user.sub,
        }),
      );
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

  // ---- detail ---------------------------------------------------------------

  async get(courseId: string) {
    return this.tenantDb.runInTenant((m) => this.buildDetail(m, courseId));
  }

  /** Module/lesson tree for the builder. */
  async tree(courseId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const course = await this.buildDetail(m, courseId);
      const mods = await m
        .getRepository(CourseModule)
        .find({ where: { courseId }, order: { sortOrder: 'ASC' } });
      const lessons = await m.getRepository(Lesson).find({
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
      const lengths = await mediaLengths(m, lessons.map((l) => l.id)); // LF28
      const byModule = new Map<string, typeof lessons>();
      for (const l of lessons) {
        const list = byModule.get(l.moduleId) ?? [];
        list.push(l);
        byModule.set(l.moduleId, list);
      }
      // OP174: the builder names the zone fixed dates open in (instructors cannot read workspace settings).
      const tz = await workspaceTimeZone(m); // OP224: the one zone reader
      return {
        course,
        workspace_time_zone: tz,
        modules: mods.map((mod) => ({
          id: mod.id,
          title: mod.title,
          sort_order: mod.sortOrder,
          // LF4: the builder shows the saved unlock day.
          unlock_offset_days: mod.unlockOffsetDays,
          unlock_date: mod.unlockDate ?? null,
          lessons: (byModule.get(mod.id) ?? []).map((l) => ({
            id: l.id,
            content_type: l.contentType,
            title: l.title,
            sort_order: l.sortOrder,
            estimated_duration_minutes: l.estimatedDurationMinutes,
            media_duration_seconds: lengths.get(l.id) ?? null, // LF28: real clip length (video/audio)
            is_required: l.isRequired,
            unlock_offset_days: l.unlockOffsetDays,
            unlock_date: l.unlockDate ?? null,
          })),
        })),
      };
    });
  }

  private async buildDetail(m: EntityManager, courseId: string) {
    const c = await m.getRepository(Course).findOne({ where: { id: courseId } });
    if (!c) throw this.notFound();

    const owner = (await this.userRefMap(m, [c.ownerId])).get(c.ownerId) ?? null;
    const categoryName = c.categoryId
      ? ((await this.categoryMap(m, [c.categoryId])).get(c.categoryId) ?? null)
      : null;
    const collaborators = await this.fetchCollaborators(m, courseId);
    // OP170: Settings asks before a drip change on a published course that has learners. A live
    // count of every enrolment (ended ones too: their completed lessons are kept), not the
    // stored counter, which only ever goes up.
    const [{ n: enrolmentCount }] = await m.query(`SELECT COUNT(*)::int n FROM enrolments WHERE course_id = $1`, [courseId]);
    // OP197: Settings asks before turning certificates on when this is above 0.
    const completedWithoutCertificate = c.issuesCertificate ? 0 : (await this.completedWithoutCertificate(m, courseId)).length;
    // SW24: who the course is for.
    const audienceDesignations: Array<{ designation_id: number }> = await m.query(
      `SELECT designation_id FROM course_designations WHERE course_id = $1 ORDER BY designation_id`,
      [courseId],
    );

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
      enrolment_count: enrolmentCount as number,
      estimated_duration_minutes: c.estimatedDurationMinutes,
      default_due_date_offset_days: c.defaultDueDateOffsetDays,
      validity_period_days: c.validityPeriodDays,
      re_enrolment_policy: c.reEnrolmentPolicy,
      closed_access: c.closedAccess, // SEC69
      // SW24: who the course is for; an empty list means everyone.
      audience_designation_ids: audienceDesignations.map((r) => r.designation_id),
      audience_genders: AUDIENCE_GENDERS.filter((g) => (c.audienceGenders ?? []).includes(g)),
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
      // Not persisted in the current schema (no column) — returned for UI shape
      // stability. See dto/course.dto.ts note.
      learning_objectives: [] as string[],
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

  async update(courseId: string, dto: UpdateCourseDto, role: CourseRole = 'admin') {
    // OP188: checked before anything is saved, so a mixed request changes nothing.
    const sent = Object.keys(dto).filter((k) => (dto as Record<string, unknown>)[k] !== undefined);
    if (role === 'collaborator' && sent.some((k) => !COLLABORATOR_FIELDS.has(k)))
      throw new ForbiddenException({
        error: { code: 'course_owner_only', message: 'Only the course owner or a workspace admin can change these settings.' },
      });
    if (role !== 'admin' && sent.some((k) => ADMIN_ONLY_FIELDS.has(k)))
      throw new ForbiddenException({
        error: {
          code: 'certificate_override_admin_only',
          message: "Only a workspace admin can set the certificate's custom title, subtitle or signatory.",
        },
      });
    const imageMax = await this.uploadLimits.bytes('courseImage'); // LF83
    // Cover/thumbnail may arrive as an inline data URL, which bypasses multer entirely:
    // size-check them here or a 12 MB base64 blob lands in the tenant table. LF67: then
    // saved as an optimised WebP, before the transaction so it is not held open meanwhile.
    assertDataUrlWithin(dto.cover_image_url, imageMax, 'The cover image');
    assertDataUrlWithin(dto.thumbnail_url, imageMax, 'The thumbnail');
    const cover = await optimiseImageDataUrl(dto.cover_image_url, 'courseCover');
    const thumbnail = await optimiseImageDataUrl(dto.thumbnail_url, 'squareThumb');
    let audienceChange: AudienceChange | undefined; // SW61: who got or lost the course by the ticks
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Course);
      const course = await this.loadForMutation(m, courseId);
      const patch: Partial<Course> = {};

      if (dto.slug !== undefined) {
        if (course.status !== 'draft')
          throw new ConflictException({
            error: { code: 'slug_locked', message: 'Slug is locked after publish.' },
          });
        const slug = this.slug.slugify(dto.slug);
        if (!(await this.slug.isAvailable(m, slug, courseId)))
          throw new ConflictException({
            error: { code: 'slug_taken', message: 'That slug is already in use.' },
          });
        patch.slug = slug;
      }

      if (dto.category_id !== undefined) {
        await this.assertCategoryExists(m, dto.category_id); // LF82: cannot be cleared
        patch.categoryId = dto.category_id;
      }

      if (dto.full_description !== undefined) {
        const clean = this.sanitizer.sanitize(
          dto.full_description,
          COURSE_DESCRIPTION_MAX_BYTES,
          'description_too_large',
        );
        patch.fullDescription = clean;
        patch.fullDescriptionPlain = this.sanitizer.toPlainText(clean);
      }

      // Drip consistency (mirror of the DB CHECK; friendlier error).
      const nextDrip = dto.drip_mode ?? course.dripMode;
      const nextGran =
        dto.schedule_granularity !== undefined
          ? dto.schedule_granularity
          : course.scheduleGranularity;
      const nextMode =
        dto.schedule_date_mode !== undefined
          ? dto.schedule_date_mode
          : course.scheduleDateMode;
      if (
        ['scheduled', 'scheduled_and_sequential'].includes(nextDrip) &&
        (!nextGran || !nextMode)
      ) {
        throw new ConflictException({
          error: {
            code: 'drip_config_inconsistent',
            message: 'Scheduled drip needs schedule_granularity and schedule_date_mode.',
          },
        });
      }

      // SW24: who the course is for. A sent list takes the place of the stored one. Every id
      // must be in the company's list; a refused list changes nothing of the request.
      const audienceIds =
        dto.audience_designation_ids === undefined ? undefined : [...dto.audience_designation_ids].sort((a, b) => a - b);
      if (audienceIds?.length) {
        const known: Array<{ id: number }> = await m.query(`SELECT id FROM designations WHERE id = ANY($1::int[])`, [audienceIds]);
        const have = new Set(known.map((r) => r.id));
        if (audienceIds.some((id) => !have.has(id)))
          throw new BadRequestException({
            error: { code: 'unknown_designation', message: 'A designation you ticked is no longer in the list. Reload the page and try again.' },
          });
      }
      if (dto.audience_genders !== undefined) {
        const sent = dto.audience_genders;
        patch.audienceGenders = AUDIENCE_GENDERS.filter((g) => sent.includes(g));
      }

      // OP197 (user 2026-12-05): turning certificates on gives one to learners who already
      // completed, but only after the admin confirmed it (issue_to_completed).
      const issueTo =
        dto.issues_certificate === true && course.issuesCertificate === false
          ? await this.completedWithoutCertificate(m, courseId)
          : [];
      if (issueTo.length && dto.issue_to_completed !== true)
        throw new ConflictException({
          error: {
            code: 'certificates_need_confirm',
            message: `${issueTo.length} learner${issueTo.length === 1 ? '' : 's'} already completed this course. Confirm to issue their certificates.`,
            count: issueTo.length,
          },
        });

      if (dto.title !== undefined) patch.title = dto.title;
      if (dto.short_description !== undefined) patch.shortDescription = dto.short_description;
      // Checked and optimised above (LF67).
      if (dto.cover_image_url !== undefined) patch.coverImageStorageKey = cover ?? null;
      if (dto.thumbnail_url !== undefined) patch.thumbnailStorageKey = thumbnail ?? null;
      if (dto.estimated_duration_minutes !== undefined)
        patch.estimatedDurationMinutes = dto.estimated_duration_minutes;
      if (dto.default_due_date_offset_days !== undefined)
        patch.defaultDueDateOffsetDays = dto.default_due_date_offset_days;
      if (dto.validity_period_days !== undefined)
        patch.validityPeriodDays = dto.validity_period_days;
      if (dto.re_enrolment_policy !== undefined)
        patch.reEnrolmentPolicy = dto.re_enrolment_policy;
      if (dto.closed_access !== undefined)
        patch.closedAccess = dto.closed_access; // SEC69
      if (dto.drip_mode !== undefined) patch.dripMode = dto.drip_mode;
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
      // M6 certificate config. Empty strings normalise to null (= use tenant default).
      if (dto.issues_certificate !== undefined) patch.issuesCertificate = dto.issues_certificate;
      if (dto.certificate_template_override_title !== undefined)
        patch.certificateTemplateOverrideTitle = dto.certificate_template_override_title?.trim() || null;
      if (dto.certificate_template_override_subtitle !== undefined)
        patch.certificateTemplateOverrideSubtitle = dto.certificate_template_override_subtitle?.trim() || null;
      if (dto.certificate_signatory_override_id !== undefined)
        patch.certificateSignatoryOverrideId = dto.certificate_signatory_override_id || null;

      if (Object.keys(patch).length === 0 && audienceIds === undefined) return; // no-op PATCH (scope §16)

      // SW62: what was ticked before, read before the save, for the history on the Audience card.
      const audienceSent = audienceIds !== undefined || patch.audienceGenders !== undefined;
      const ticks = audienceSent ? await this.audienceTicks(m, course, audienceIds, patch.audienceGenders) : undefined;

      if (Object.keys(patch).length) await repo.update({ id: courseId }, patch);
      if (audienceIds !== undefined) {
        // SW24: the sent list takes the place of the stored one.
        await m.query(`DELETE FROM course_designations WHERE course_id = $1 AND NOT (designation_id = ANY($2::int[]))`, [courseId, audienceIds]);
        if (audienceIds.length)
          await m.query(
            `INSERT INTO course_designations (course_id, designation_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING`,
            [courseId, audienceIds],
          );
        // The course row itself did not change: mark the change on it, as a column change does.
        if (Object.keys(patch).length === 0) await m.query(`UPDATE courses SET updated_at = now() WHERE id = $1`, [courseId]);
      }
      if (audienceSent) audienceChange = await this.audience.sync(m, { courseId }, ticks);
      // OP197: their certificates wait in certificate_requests; the retry run started below
      // (certRetry.kick) issues them, each with the enrolment row locked, so never twice.
      if (issueTo.length) {
        await m.query(
          `INSERT INTO certificate_requests (enrolment_id, user_id, course_id, status, tries, first_waiting_at)
           SELECT e.id, e.user_id, e.course_id, 'waiting', 0, now() FROM enrolments e WHERE e.id = ANY($1)
           ON CONFLICT (enrolment_id) DO UPDATE SET status = 'waiting', reason = NULL, updated_at = now()
             WHERE certificate_requests.status <> 'issued'`,
          [issueTo],
        );
      }
      // LF22: description and inline images count towards the workspace's storage.
      if (patch.fullDescription !== undefined || patch.coverImageStorageKey !== undefined
        || patch.thumbnailStorageKey !== undefined || patch.signatoryImageUrlOverride !== undefined) {
        await recomputeCourseStorage(m, courseId);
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
    // LF6: a course signatory can release waiting certificates; turning certificates
    // off for the course clears its waiting ones (the learner then sees no certificate).
    if (dto.certificate_signatory_override_id !== undefined || dto.issues_certificate !== undefined) this.certRetry.kick();
    const saved = await this.get(courseId);
    return audienceChange ? { ...saved, audience_change: audienceChange } : saved;
  }

  // ---- publish / readiness --------------------------------------------------

  async publishReadiness(courseId: string): Promise<any> {
    return this.tenantDb.runInTenant((m) => this.publishValidator.validate(m, courseId));
  }

  async publish(courseId: string) {
    const result = await this.tenantDb.runInTenant(async (m) => {
      const course = await this.loadForMutation(m, courseId);
      if (course.status !== 'draft')
        throw new ConflictException({
          error: { code: 'course_not_draft', message: 'Only draft courses can be published.' },
        });

      const readiness = await this.publishValidator.validate(m, courseId);
      if (!readiness.ready) {
        throw new UnprocessableEntityException({
          error: {
            code: 'publish_validation_failed',
            message: `Course has ${readiness.blocking_issues.length} issue(s) blocking publish.`,
            details: { blocking_issues: readiness.blocking_issues },
          },
        });
      }

      const publishedAt = new Date();
      await m.getRepository(Course).update({ id: courseId }, { status: 'published', publishedAt });
      await this.audience.sync(m, { courseId }); // SW61: the ticks of the draft count from now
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

  // ---- archive --------------------------------------------------------------

  async archive(courseId: string, dto: ArchiveCourseDto) {
    await this.tenantDb.runInTenant(async (m) => {
      const course = await this.loadForMutation(m, courseId);
      if (course.status === 'archived')
        throw new ConflictException({
          error: { code: 'course_already_archived', message: 'Course is already archived.' },
        });
      await m
        .getRepository(Course)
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

  /**
   * OP189 (DEC-218 Q9, answers 2026-12-05): an archived course comes back. One that was published
   * before is Published again (new enrolments allowed); one archived while still a draft goes back
   * to Draft, so it passes the publish checklist before it goes live. Learners and progress are
   * untouched (archiving never removed them).
   */
  async unarchive(courseId: string) {
    await this.tenantDb.runInTenant(async (m) => {
      const course = await m.getRepository(Course).findOne({ where: { id: courseId } });
      if (!course) throw this.notFound();
      if (course.status !== 'archived')
        throw new ConflictException({
          error: { code: 'course_not_archived', message: 'Only an archived course can be unarchived.' },
        });
      const status = course.publishedAt ? 'published' : 'draft';
      await m.getRepository(Course).update({ id: courseId }, { status, archivedAt: null });
      await this.audience.sync(m, { courseId }); // SW61: people who got a ticked designation meanwhile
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

  // ---- delete / restore ------------------------------------------------------

  /**
   * Soft-delete a course together with its modules and lessons, all stamped
   * with the SAME timestamp.
   *
   * Cascading in application code rather than letting Postgres do it is the
   * whole point: `lessons.course_id` is ON DELETE NO ACTION (so a hard delete
   * fails outright) and `modules.course_id` is CASCADE (so it would silently
   * destroy modules). Marking instead keeps every lesson_video row, which is
   * what puts those Bunny videos inside the retention window.
   *
   * The shared timestamp makes restore precise — only the rows deleted *with*
   * the course come back, not ones deleted individually beforehand.
   */
  async remove(courseId: string, force = false, deletedBy: string | null = null): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      const course = await m.getRepository(Course).findOne({ where: { id: courseId } });
      if (!course) throw this.notFound();

      // Enrolled learners lose access to a course that disappears, so this
      // needs an explicit confirmation rather than happening by accident.
      // OP198: each learner who still has the course in My Courses, once (wording agreed 2026-12-05).
      const enrolments = (await this.learnersWithCourse(m, [courseId])).get(courseId) ?? 0;
      if (enrolments > 0 && !force) {
        throw new ConflictException({
          error: {
            code: 'course_has_enrolments',
            message: `${enrolments} learner${enrolments === 1 ? ' has' : 's have'} this course in My Courses and will lose it.`,
            details: { enrolment_count: enrolments, force_available: true },
          },
        });
      }

      const deletedAt = new Date();
      await m.query(
        `UPDATE lessons SET deleted_at = $2 WHERE course_id = $1 AND deleted_at IS NULL`,
        [courseId, deletedAt],
      );
      await m.query(
        `UPDATE modules SET deleted_at = $2 WHERE course_id = $1 AND deleted_at IS NULL`,
        [courseId, deletedAt],
      );
      // OP190 (answers 2026-12-05): the slug is unique over every row, deleted ones too, so a deleted
      // course frees its slug: "<old slug>-deleted-<first 8 characters of the id>", the old part cut
      // short to fit the 150-character column. A restore keeps this changed slug.
      await m.query(
        `UPDATE courses SET deleted_at = $2, deleted_by = $3, files_purged_at = NULL,
                slug = LEFT(slug, 150 - 17) || '-deleted-' || LEFT(id::text, 8)
          WHERE id = $1`,
        [courseId, deletedAt, deletedBy],
      );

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

  /**
   * Deleted courses for the admin's read-only Deleted list (LF35), newest first: who deleted
   * each one, when, and when the nightly retention job removes (or removed) its files.
   * `retention_days` is the workspace setting the files wait for (default 30).
   */
  async listDeleted(): Promise<{
    retention_days: number;
    courses: Array<{
      id: string; title: string; deleted_at: string; lesson_count: number;
      deleted_by_name: string | null; files_remove_on: string; files_removed_at: string | null;
    }>;
  }> {
    return this.tenantDb.runInTenant(async (m) => {
      const days = await retentionDays(m);
      const rows = await m.query(
        `SELECT c.id, c.title, c.deleted_at, c.files_purged_at, u.name AS deleted_by_name,
                (SELECT COUNT(*)::int FROM lessons l
                  WHERE l.course_id = c.id AND l.deleted_at = c.deleted_at) AS lesson_count
           FROM courses c
           LEFT JOIN users u ON u.id = c.deleted_by
          WHERE c.deleted_at IS NOT NULL
          ORDER BY c.deleted_at DESC`,
      );
      return {
        retention_days: days,
        courses: rows.map((r: { id: string; title: string; deleted_at: Date; files_purged_at: Date | null; deleted_by_name: string | null; lesson_count: number }) => ({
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

  /**
   * Undo a course delete, bringing back only the modules and lessons deleted
   * alongside it. Refused once any of its videos have been purged, since the
   * course would come back with dead players.
   *
   * LF35: admins cannot call this (no route); it is kept for OP80 (a super admin
   * restores on request). It is refused when the course does not fit in the free
   * storage, so deleting and restoring can never take a workspace over its plan.
   */
  async restore(courseId: string): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      const course = await m
        .getRepository(Course)
        .findOne({ where: { id: courseId }, withDeleted: true });
      if (!course) throw this.notFound();
      if (!course.deletedAt) return; // already live — idempotent

      const [{ c: purged }] = await m.query(
        `SELECT COUNT(*)::int c
           FROM lessons l JOIN lesson_video v ON v.lesson_id = l.id
          WHERE l.course_id = $1 AND v.bunny_purged_at IS NOT NULL`,
        [courseId],
      );
      if (purged > 0) {
        throw new ConflictException({
          error: {
            code: 'course_videos_purged',
            message: `This course cannot be restored: ${purged} of its videos were permanently deleted from storage after the retention period.`,
          },
        });
      }
      const [{ purged_files }] = await m.query(`SELECT files_purged_at IS NOT NULL AS purged_files FROM courses WHERE id = $1`, [courseId]);
      if (purged_files) {
        throw new ConflictException({
          error: { code: 'course_files_purged', message: 'This course cannot be restored: its files were removed from storage after the retention period.' },
        });
      }
      await this.assertRoomToRestore(m, Number(course.storageBytes) || 0);

      await m.query(
        `UPDATE lessons SET deleted_at = NULL WHERE course_id = $1 AND deleted_at = $2`,
        [courseId, course.deletedAt],
      );
      await m.query(
        `UPDATE modules SET deleted_at = NULL WHERE course_id = $1 AND deleted_at = $2`,
        [courseId, course.deletedAt],
      );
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

  /** LF35: a restored course counts again, so it must fit in the free storage (same rule as an upload). */
  private async assertRoomToRestore(m: EntityManager, bytes: number): Promise<void> {
    await assertRoomToRestore(m, this.limits, bytes);
  }

  // ---- owner reassignment (Tenant Admin only) -------------------------------

  async reassignOwner(courseId: string, dto: ReassignOwnerDto) {
    await this.tenantDb.runInTenant(async (m) => {
      const course = await this.loadForMutation(m, courseId);
      await this.assertAuthoringRole(m, dto.owner_id, 'target_user_not_authoring_role');
      await m.getRepository(Course).update({ id: courseId }, { ownerId: dto.owner_id });
      // OP196: an owner is never also a collaborator (adding the owner is refused with user_is_owner).
      await m.getRepository(CourseCollaborator).delete({ courseId, userId: dto.owner_id });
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

  // ---- collaborators --------------------------------------------------------

  async listCollaborators(courseId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const course = await m
        .getRepository(Course)
        .findOne({ where: { id: courseId }, select: { id: true, ownerId: true } });
      if (!course) throw this.notFound();
      const owner = (await this.userRefMap(m, [course.ownerId])).get(course.ownerId) ?? null;
      const collaborators = await this.fetchCollaborators(m, courseId, true);
      return { owner, collaborators };
    });
  }

  async addCollaborator(courseId: string, dto: AddCollaboratorDto, actor: AuthUser) {
    return this.tenantDb.runInTenant(async (m) => {
      const collabRepo = m.getRepository(CourseCollaborator);
      const course = await m
        .getRepository(Course)
        .findOne({ where: { id: courseId }, select: { id: true, ownerId: true } });
      if (!course) throw this.notFound();
      if (course.ownerId === dto.user_id)
        throw new UnprocessableEntityException({
          error: { code: 'user_is_owner', message: 'The owner cannot also be a collaborator.' },
        });
      await this.assertAuthoringRole(m, dto.user_id, 'user_not_authoring_role');
      const dupe = await collabRepo.findOne({
        where: { courseId, userId: dto.user_id },
      });
      if (dupe)
        throw new ConflictException({
          error: { code: 'user_already_collaborator', message: 'Already a collaborator.' },
        });

      await collabRepo.save(
        collabRepo.create({ courseId, userId: dto.user_id, addedBy: actor.sub }),
      );
      await this.audit.logWith(m, {
        action: 'course.collaborator_added',
        category: 'course',
        entityType: 'course',
        entityId: courseId,
        after: { user_id: dto.user_id },
      });
      return (await this.fetchCollaborators(m, courseId, true)).find(
        (col) => col.id === dto.user_id,
      );
    });
  }

  async removeCollaborator(courseId: string, userId: string) {
    await this.tenantDb.runInTenant(async (m) => {
      const result = await m
        .getRepository(CourseCollaborator)
        .delete({ courseId, userId });
      // DELETE is idempotent; audit only when a row was actually removed.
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

  // ---- destructive-impact dry run --------------------------------------------

  /**
   * OP96: what deleting a lesson or module would do, shown in the builder before the admin
   * confirms. The "blocked" answer uses the same checks as the delete itself
   * (lessons.service / modules.service remove), so the dialog never offers a delete the
   * API then refuses:
   *  - learners_with_progress: learners who started or completed the lesson(s);
   *  - would_complete: active enrolments that have finished every required lesson left,
   *    so the delete completes them (notification, certificate if the course gives one);
   *  - can_delete / blocked_reason: a module with any learner progress is never deleted;
   *    a lesson with progress only when the workspace allows it (Settings); on a published
   *    course, never the last required lesson or the module holding them (OP176).
   * The other actions are not used by the admin app yet and answer "no impact".
   */
  async destructiveImpact(courseId: string, dto: DestructiveImpactDto) {
    const none = {
      affected_learners: 0,
      affected_enrolments: 0,
      affected_certificates: 0,
      learners_with_progress: 0,
      would_complete: 0,
      can_delete: true,
      blocked_reason: null as 'last_required_lesson' | 'lesson_has_learner_progress' | 'module_has_learner_progress' | null,
      warning_message: '',
    };
    if (dto.action !== 'delete_lesson' && dto.action !== 'delete_module') return none;
    return this.tenantDb.runInTenant(async (m) => {
      const isModule = dto.action === 'delete_module';
      const owner: Array<{ id: string }> = await m.query(
        isModule
          ? `SELECT id FROM modules WHERE id = $1 AND course_id = $2 AND deleted_at IS NULL`
          : `SELECT id FROM lessons WHERE id = $1 AND course_id = $2 AND deleted_at IS NULL`,
        [dto.target_id, courseId],
      );
      if (!owner.length) throw this.notFound();

      // The lessons the delete removes (a module: its lessons that are still live).
      const targets: string[] = isModule
        ? (await m.query(`SELECT id FROM lessons WHERE module_id = $1 AND deleted_at IS NULL`, [dto.target_id])).map((r: { id: string }) => r.id)
        : [dto.target_id];

      // Same progress check as the delete: a module counts all its lessons' progress.
      const [{ rows, learners }] = await m.query(
        isModule
          ? `SELECT COUNT(*)::int AS rows, COUNT(DISTINCT e.user_id)::int AS learners
               FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id JOIN enrolments e ON e.id = lp.enrolment_id
              WHERE l.module_id = $1`
          : `SELECT COUNT(*)::int AS rows, COUNT(DISTINCT e.user_id)::int AS learners
               FROM lesson_progress lp JOIN enrolments e ON e.id = lp.enrolment_id
              WHERE lp.lesson_id = $1`,
        [dto.target_id],
      );
      let blocked: typeof none.blocked_reason = null;
      if (rows > 0 && isModule) blocked = 'module_has_learner_progress';
      if (rows > 0 && !isModule) {
        const [s] = await m.query(`SELECT allow_lesson_delete_with_progress AS v FROM tenant_settings LIMIT 1`);
        if (s?.v !== true) blocked = 'lesson_has_learner_progress';
      }
      // OP176: checked first by the delete too, so it is the reason shown.
      if (await wouldLeaveNoRequiredLesson(m, courseId, targets)) blocked = 'last_required_lesson';

      // Same rule as the enrolment rollup: an active enrolment completes when it has finished
      // every required lesson that is left, and at least one is left.
      const [{ n: wouldComplete }] = await m.query(
        `WITH remaining AS (
           SELECT id FROM lessons
            WHERE course_id = $1 AND deleted_at IS NULL AND is_required = true AND NOT (id = ANY($2::uuid[]))
         )
         SELECT COUNT(*)::int AS n FROM enrolments e
          WHERE e.course_id = $1 AND e.status = 'active'
            AND EXISTS (SELECT 1 FROM remaining)
            AND NOT EXISTS (
              SELECT 1 FROM remaining r
               WHERE NOT EXISTS (SELECT 1 FROM lesson_progress lp
                                  WHERE lp.enrolment_id = e.id AND lp.lesson_id = r.id AND lp.status = 'completed'))`,
        [courseId, targets],
      );
      const [{ n: active }] = await m.query(
        `SELECT COUNT(*)::int AS n FROM enrolments WHERE course_id = $1 AND status = 'active'`,
        [courseId],
      );
      return {
        ...none,
        // OP156: the delete dialog says how long the files are kept; instructors cannot read the settings.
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

  // ---- helpers --------------------------------------------------------------

  /** id → AuthorRef map for a set of user ids (dedup + single query). */
  private async userRefMap(
    m: EntityManager,
    ids: Array<string | null | undefined>,
  ): Promise<Map<string, AuthorRef>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (unique.length === 0) return new Map();
    const users = await m
      .getRepository(User)
      .find({ where: { id: In(unique) }, select: USER_REF_SELECT });
    return new Map(
      users.map((u) => [
        u.id,
        { id: u.id, name: u.name, email: u.email, avatar_url: u.avatarUrl ?? null },
      ]),
    );
  }

  private async categoryMap(
    m: EntityManager,
    ids: string[],
  ): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const cats = await m
      .getRepository(CourseCategory)
      .find({ where: { id: In(unique) }, select: { id: true, name: true } });
    return new Map(cats.map((c) => [c.id, c.name]));
  }

  /**
   * OP198 (answers 2026-12-05): per course, how many learners still have it in My Courses, each
   * person once: an active, completed or expired enrolment. A cancelled one is already gone from
   * their My Courses, so it does not count.
   */
  private async learnersWithCourse(m: EntityManager, courseIds: string[]): Promise<Map<string, number>> {
    if (!courseIds.length) return new Map();
    const rows: { course_id: string; n: number }[] = await m.query(
      `SELECT course_id, COUNT(DISTINCT user_id)::int n FROM enrolments
        WHERE course_id = ANY($1) AND status IN ('active', 'completed', 'expired')
        GROUP BY course_id`,
      [courseIds],
    );
    return new Map(rows.map((r) => [r.course_id, Number(r.n)]));
  }

  private async collaboratorCounts(
    m: EntityManager,
    courseIds: string[],
  ): Promise<Map<string, number>> {
    if (courseIds.length === 0) return new Map();
    const rows = await m
      .getRepository(CourseCollaborator)
      .createQueryBuilder('cc')
      .select('cc.courseId', 'course_id')
      .addSelect('COUNT(*)', 'count')
      .where('cc.courseId IN (:...ids)', { ids: courseIds })
      .groupBy('cc.courseId')
      .getRawMany<{ course_id: string; count: string }>();
    return new Map(rows.map((r) => [r.course_id, Number(r.count)]));
  }

  private async fetchCollaborators(
    m: EntityManager,
    courseId: string,
    withMeta = false,
  ): Promise<any[]> {
    const collabs = await m
      .getRepository(CourseCollaborator)
      .find({ where: { courseId }, order: { addedAt: 'ASC' } });
    const users = await this.userRefMap(
      m,
      collabs.flatMap((c) => [c.userId, c.addedBy]),
    );
    return collabs.map((c) => {
      const ref = users.get(c.userId);
      const base: any = {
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

  /** Loads a course for a mutation, enforcing the archived-is-read-only rule. */
  /**
   * OP197: completed enrolments of this course (not expired, end date not passed, not cancelled)
   * with no certificate. Empty while certificates are off for the workspace: nothing would be issued.
   */
  private async completedWithoutCertificate(m: EntityManager, courseId: string): Promise<string[]> {
    const [t] = await m.query(`SELECT certificates_enabled FROM public.tenants WHERE schema_name = current_schema()`);
    if (t && t.certificates_enabled === false) return [];
    const rows: Array<{ id: string }> = await m.query(
      `SELECT e.id FROM enrolments e
        WHERE e.course_id = $1 AND e.status = 'completed'
          AND (e.expires_at IS NULL OR e.expires_at > now())
          AND NOT EXISTS (SELECT 1 FROM certificates x WHERE x.enrolment_id = e.id)`,
      [courseId],
    );
    return rows.map((r) => r.id);
  }

  /** SW62: the names that get a tick or lose it with this save. A field that was not sent does not change. */
  private async audienceTicks(m: EntityManager, course: Course, ids?: number[], genders?: string[]): Promise<AudienceTicks> {
    const ticks: AudienceTicks = { ticked: [], unticked: [] };
    if (genders) {
      const had = course.audienceGenders ?? [];
      const label = (g: string) => (g === 'male' ? 'Male' : 'Female');
      ticks.ticked.push(...genders.filter((g) => !had.includes(g)).map(label));
      ticks.unticked.push(...had.filter((g) => !genders.includes(g)).map(label));
    }
    if (ids) {
      const rows: Array<{ name: string; had: boolean; has: boolean }> = await m.query(
        `SELECT d.name, cd.course_id IS NOT NULL AS had, d.id = ANY($2::int[]) AS has
           FROM designations d LEFT JOIN course_designations cd ON cd.designation_id = d.id AND cd.course_id = $1
          ORDER BY d.hierarchy, d.id`,
        [course.id, ids],
      );
      ticks.ticked.push(...rows.filter((r) => r.has && !r.had).map((r) => r.name));
      ticks.unticked.push(...rows.filter((r) => r.had && !r.has).map((r) => r.name));
    }
    return ticks;
  }

  private async loadForMutation(m: EntityManager, courseId: string): Promise<Course> {
    const course = await m.getRepository(Course).findOne({ where: { id: courseId } });
    if (!course) throw this.notFound();
    if (course.status === 'archived')
      throw new GoneException({
        error: { code: 'course_archived', message: 'Archived courses are read-only.' },
      });
    return course;
  }

  private async assertCategoryExists(m: EntityManager, id: string): Promise<void> {
    const found = await m
      .getRepository(CourseCategory)
      .findOne({ where: { id }, select: { id: true } });
    if (!found)
      throw new NotFoundException({
        error: { code: 'category_not_found', message: 'Category not found.' },
      });
  }

  private async assertAuthoringRole(
    m: EntityManager,
    userId: string,
    code: 'user_not_authoring_role' | 'target_user_not_authoring_role',
  ): Promise<void> {
    const user = await m.getRepository(User).findOne({ where: { id: userId }, select: { id: true } });
    if (!user)
      throw new NotFoundException({ error: { code: 'user_not_found', message: 'User not found.' } });
    const roles = await m.getRepository(UserRole).find({ where: { userId }, select: { role: true } });
    const ok = roles.some((r) => r.role === 'tenant_admin' || r.role === 'instructor');
    if (!ok)
      throw new UnprocessableEntityException({
        error: { code, message: 'User must be an Instructor or Workspace Admin.' },
      });
  }

  private notFound() {
    return new NotFoundException({
      error: { code: 'course_not_found', message: 'Course not found.' },
    });
  }
}

function iso(value: Date | null | undefined): string | null {
  return value ? new Date(value).toISOString() : null;
}

/** The workspace's retention days for deleted content (tenant_settings; default 30). */
export async function retentionDays(m: EntityManager): Promise<number> {
  const [row] = await m.query(`SELECT bunny_video_delete_after_days AS days FROM tenant_settings LIMIT 1`);
  return Number(row?.days) || 30;
}
