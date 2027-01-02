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
exports.SignInEvent = void 0;
const typeorm_1 = require("typeorm");
let SignInEvent = class SignInEvent {
    id;
    occurredAt;
    userId;
    emailMasked;
    emailHash;
    event;
    result;
    reason;
    method;
    source;
    attemptNo;
    sessionId;
    ipAddress;
    userAgent;
    details;
};
exports.SignInEvent = SignInEvent;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], SignInEvent.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'occurred_at', type: 'timestamptz', default: () => 'now()' }),
    __metadata("design:type", Date)
], SignInEvent.prototype, "occurredAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'email_masked', type: 'varchar', length: 255, nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "emailMasked", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'email_hash', type: 'char', length: 64, nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "emailHash", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 40 }),
    __metadata("design:type", String)
], SignInEvent.prototype, "event", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 10 }),
    __metadata("design:type", String)
], SignInEvent.prototype, "result", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 40, nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "reason", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 20, nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "method", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 20, nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "source", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'attempt_no', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "attemptNo", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'session_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "sessionId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'ip_address', type: 'inet', nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "ipAddress", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_agent', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "userAgent", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'jsonb', nullable: true }),
    __metadata("design:type", Object)
], SignInEvent.prototype, "details", void 0);
exports.SignInEvent = SignInEvent = __decorate([
    (0, typeorm_1.Entity)({ name: 'sign_in_events' })
], SignInEvent);
//# sourceMappingURL=sign-in-event.entity.js.map