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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminNotificationsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const rxjs_1 = require("rxjs");
const async_context_1 = require("../../common/context/async-context");
const session_service_1 = require("../auth/services/session.service");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../../common/guards/roles.guard");
const roles_decorator_1 = require("../../common/decorators/roles.decorator");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const notification_service_1 = require("./notification.service");
const ADMIN_APP_ROLES = ['tenant_admin', 'manager', 'instructor'];
let AdminNotificationsController = class AdminNotificationsController {
    svc;
    sessions;
    constructor(svc, sessions) {
        this.svc = svc;
        this.sessions = sessions;
    }
    list(u, unreadOnly, eventKeys, since, page, pageSize) {
        const keys = eventKeys ? (Array.isArray(eventKeys) ? eventKeys : [eventKeys]) : undefined;
        return this.svc.list(u.sub, {
            unread_only: unreadOnly === 'true',
            event_keys: keys,
            since,
            page: page ? parseInt(page, 10) : undefined,
            page_size: pageSize ? parseInt(pageSize, 10) : undefined,
        }, 'admin');
    }
    markAll(u) {
        return this.svc.markAllRead(u.sub, 'admin');
    }
    markRead(id, u) {
        return this.svc.markRead(u.sub, id, 'admin');
    }
    stream(u) {
        const events = this.svc.subscribe((0, async_context_1.getTenantSchemaOrThrow)(), u.sub).pipe((0, rxjs_1.filter)((ev) => this.svc.appOf(JSON.parse(ev.data).event_key) === 'admin'));
        const heartbeat = (0, rxjs_1.interval)(25_000).pipe((0, rxjs_1.map)(() => ({ type: 'heartbeat', data: '' })));
        const schema = (0, async_context_1.getTenantSchemaOrThrow)();
        const everyMs = (Number(process.env.SSE_SESSION_CHECK_SEC) || 30) * 1000;
        const platformAdmin = (u.roles ?? []).includes('super_admin');
        const ended$ = (0, rxjs_1.from)(this.sessions.activeIdInSchema(schema, u.jti)).pipe((0, rxjs_1.switchMap)((id) => id
            ? (0, rxjs_1.interval)(everyMs).pipe((0, rxjs_1.switchMap)(() => (0, rxjs_1.from)(Promise.all([
                this.sessions.isLiveInSchema(schema, id),
                platformAdmin ? Promise.resolve(true) : this.sessions.hasRoleInSchema(schema, u.sub, ADMIN_APP_ROLES),
            ]))), (0, rxjs_1.filter)(([live, allowed]) => !live || !allowed))
            : (0, rxjs_1.of)(true)), (0, rxjs_1.take)(1));
        return (0, rxjs_1.merge)(events, heartbeat).pipe((0, rxjs_1.takeUntil)(ended$));
    }
};
exports.AdminNotificationsController = AdminNotificationsController;
__decorate([
    (0, common_1.Get)(),
    (0, swagger_1.ApiOperation)({ summary: 'List the admin notification inbox' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)('unread_only')),
    __param(2, (0, common_1.Query)('event_keys')),
    __param(3, (0, common_1.Query)('since')),
    __param(4, (0, common_1.Query)('page')),
    __param(5, (0, common_1.Query)('page_size')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object, String, String, String]),
    __metadata("design:returntype", void 0)
], AdminNotificationsController.prototype, "list", null);
__decorate([
    (0, common_1.Post)('mark-all-read'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Mark all notifications as read' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminNotificationsController.prototype, "markAll", null);
__decorate([
    (0, common_1.Patch)(':id/read'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Mark one notification as read' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AdminNotificationsController.prototype, "markRead", null);
__decorate([
    (0, common_1.Sse)('stream'),
    (0, swagger_1.ApiOperation)({ summary: 'Real-time admin notification stream (SSE)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", rxjs_1.Observable)
], AdminNotificationsController.prototype, "stream", null);
exports.AdminNotificationsController = AdminNotificationsController = __decorate([
    (0, swagger_1.ApiTags)('admin-notifications'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin/notifications'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('tenant_admin', 'manager', 'instructor', 'super_admin'),
    __metadata("design:paramtypes", [notification_service_1.NotificationService,
        session_service_1.SessionService])
], AdminNotificationsController);
//# sourceMappingURL=admin-notifications.controller.js.map