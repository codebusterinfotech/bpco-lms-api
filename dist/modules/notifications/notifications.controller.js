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
exports.NotificationsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const rxjs_1 = require("rxjs");
const async_context_1 = require("../../common/context/async-context");
const session_service_1 = require("../auth/services/session.service");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const notification_service_1 = require("./notification.service");
let NotificationsController = class NotificationsController {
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
        });
    }
    markAll(u) {
        return this.svc.markAllRead(u.sub);
    }
    markRead(id, u) {
        return this.svc.markRead(u.sub, id);
    }
    stream(u) {
        const schema = (0, async_context_1.getTenantSchemaOrThrow)();
        const everyMs = (Number(process.env.SSE_SESSION_CHECK_SEC) || 30) * 1000;
        const ended$ = (0, rxjs_1.from)(this.sessions.activeIdInSchema(schema, u.jti)).pipe((0, rxjs_1.switchMap)((id) => id
            ? (0, rxjs_1.interval)(everyMs).pipe((0, rxjs_1.switchMap)(() => (0, rxjs_1.from)(this.sessions.isLiveInSchema(schema, id))), (0, rxjs_1.filter)((live) => !live))
            : (0, rxjs_1.of)(true)), (0, rxjs_1.take)(1));
        return this.svc
            .subscribe((0, async_context_1.getTenantSchemaOrThrow)(), u.sub)
            .pipe((0, rxjs_1.filter)((ev) => this.svc.appOf(JSON.parse(ev.data).event_key) === 'learner'), (0, rxjs_1.takeUntil)(ended$), (0, rxjs_1.finalize)(() => undefined));
    }
};
exports.NotificationsController = NotificationsController;
__decorate([
    (0, common_1.Get)(),
    (0, swagger_1.ApiOperation)({ summary: 'List the learner notification inbox' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)('unread_only')),
    __param(2, (0, common_1.Query)('event_keys')),
    __param(3, (0, common_1.Query)('since')),
    __param(4, (0, common_1.Query)('page')),
    __param(5, (0, common_1.Query)('page_size')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object, String, String, String]),
    __metadata("design:returntype", void 0)
], NotificationsController.prototype, "list", null);
__decorate([
    (0, common_1.Post)('mark-all-read'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Mark all notifications as read' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], NotificationsController.prototype, "markAll", null);
__decorate([
    (0, common_1.Patch)(':id/read'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Mark one notification as read' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], NotificationsController.prototype, "markRead", null);
__decorate([
    (0, common_1.Sse)('stream'),
    (0, swagger_1.ApiOperation)({ summary: 'Real-time notification stream (SSE)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", rxjs_1.Observable)
], NotificationsController.prototype, "stream", null);
exports.NotificationsController = NotificationsController = __decorate([
    (0, swagger_1.ApiTags)('learner'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('learner/notifications'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __metadata("design:paramtypes", [notification_service_1.NotificationService,
        session_service_1.SessionService])
], NotificationsController);
//# sourceMappingURL=notifications.controller.js.map