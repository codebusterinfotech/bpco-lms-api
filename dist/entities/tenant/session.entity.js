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
exports.Session = void 0;
const typeorm_1 = require("typeorm");
let Session = class Session {
    id;
    userId;
    accessTokenJti;
    refreshTokenHash;
    clientPlatform;
    deviceLabel;
    ipAddress;
    ipCountry;
    userAgent;
    createdAt;
    lastActiveAt;
    expiresAt;
    revokedAt;
    revokedReason;
    authMethod;
    persistent;
    previousRefreshHash;
    rotatedAt;
};
exports.Session = Session;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], Session.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_id', type: 'uuid' }),
    __metadata("design:type", String)
], Session.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'access_token_jti', type: 'varchar', length: 64, unique: true }),
    __metadata("design:type", String)
], Session.prototype, "accessTokenJti", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'refresh_token_hash', type: 'varchar', length: 255, unique: true }),
    __metadata("design:type", String)
], Session.prototype, "refreshTokenHash", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'client_platform', type: 'varchar', length: 20 }),
    __metadata("design:type", String)
], Session.prototype, "clientPlatform", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'device_label', type: 'varchar', length: 255, nullable: true }),
    __metadata("design:type", Object)
], Session.prototype, "deviceLabel", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'ip_address', type: 'inet' }),
    __metadata("design:type", String)
], Session.prototype, "ipAddress", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'ip_country', type: 'varchar', length: 2, nullable: true }),
    __metadata("design:type", Object)
], Session.prototype, "ipCountry", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_agent', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Session.prototype, "userAgent", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Session.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_active_at', type: 'timestamptz', default: () => 'now()' }),
    __metadata("design:type", Date)
], Session.prototype, "lastActiveAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'expires_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Session.prototype, "expiresAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'revoked_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Session.prototype, "revokedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'revoked_reason', type: 'varchar', length: 30, nullable: true }),
    __metadata("design:type", Object)
], Session.prototype, "revokedReason", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'auth_method', type: 'varchar', length: 20, nullable: true }),
    __metadata("design:type", Object)
], Session.prototype, "authMethod", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'boolean', default: true }),
    __metadata("design:type", Boolean)
], Session.prototype, "persistent", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'previous_refresh_hash', type: 'varchar', length: 255, nullable: true }),
    __metadata("design:type", Object)
], Session.prototype, "previousRefreshHash", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'rotated_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Session.prototype, "rotatedAt", void 0);
exports.Session = Session = __decorate([
    (0, typeorm_1.Entity)({ name: 'sessions' })
], Session);
//# sourceMappingURL=session.entity.js.map