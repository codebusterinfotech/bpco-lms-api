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
exports.ActivityFeedAggregator = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
let ActivityFeedAggregator = class ActivityFeedAggregator {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run() {
        return this.tenantDb.runInTenant(async (m) => {
            const rows = await m.query(`
        (
          SELECT 'ec:' || e.id::text AS id, 'enrolment_created' AS type, e.enrolled_at AS occurred_at,
                 u.name AS actor_display_name, c.title AS subject_title, NULL::text AS reference_id
          FROM enrolments e
          JOIN users u ON u.id = e.user_id
          JOIN courses c ON c.id = e.course_id
          ORDER BY e.enrolled_at DESC
          LIMIT 15
        )
        UNION ALL
        (
          SELECT 'cc:' || e.id::text, 'course_completed', e.completed_at,
                 u.name, c.title, NULL::text
          FROM enrolments e
          JOIN users u ON u.id = e.user_id
          JOIN courses c ON c.id = e.course_id
          WHERE e.completed_at IS NOT NULL
          ORDER BY e.completed_at DESC
          LIMIT 15
        )
        UNION ALL
        (
          SELECT 'ci:' || cert.id::text, 'certificate_issued', cert.issued_at,
                 COALESCE(u.name, cert.learner_name_snapshot),
                 COALESCE(c.title, cert.course_title_snapshot),
                 cert.certificate_id_text
          FROM certificates cert
          LEFT JOIN users u ON u.id = cert.user_id
          LEFT JOIN courses c ON c.id = cert.course_id
          WHERE cert.is_revoked = false AND cert.issued_at IS NOT NULL
          ORDER BY cert.issued_at DESC
          LIMIT 15
        )
        UNION ALL
        (
          SELECT 'qz:' || qa.id::text,
                 CASE WHEN qa.passed THEN 'quiz_passed' ELSE 'quiz_failed' END,
                 qa.submitted_at, u.name, c.title, NULL::text
          FROM quiz_attempts qa
          JOIN enrolments e ON e.id = qa.enrolment_id
          JOIN users u ON u.id = qa.user_id
          JOIN courses c ON c.id = e.course_id
          WHERE qa.submitted_at IS NOT NULL
            AND qa.id IN (
              SELECT DISTINCT ON (user_id, quiz_id) id
              FROM quiz_attempts
              WHERE submitted_at IS NOT NULL
              ORDER BY user_id, quiz_id, submitted_at DESC
            )
          ORDER BY qa.submitted_at DESC
          LIMIT 15
        )
        ORDER BY occurred_at DESC
        LIMIT 15`);
            return rows.map((r) => ({
                id: r.id,
                type: r.type,
                occurred_at: new Date(r.occurred_at).toISOString(),
                actor_display_name: r.actor_display_name ?? 'Unknown',
                subject_title: r.subject_title ?? 'Untitled',
                reference_id: r.reference_id ?? null,
            }));
        });
    }
};
exports.ActivityFeedAggregator = ActivityFeedAggregator;
exports.ActivityFeedAggregator = ActivityFeedAggregator = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], ActivityFeedAggregator);
//# sourceMappingURL=activity-feed.aggregator.js.map