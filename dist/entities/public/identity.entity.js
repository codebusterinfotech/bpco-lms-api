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
exports.Identity = void 0;
const typeorm_1 = require("typeorm");
const email_crypto_1 = require("../../common/crypto/email-crypto");
let Identity = class Identity {
    id;
    emailHash;
    email;
    passwordHash;
    passwordChangedAt;
    mustChangePassword;
    emailUnproven;
    totpSecretEnc;
    totpEnabledAt;
    totpRecoveryCodes;
    totpLastStep;
    totpResetRequestedAt;
    totpResetAt;
    totpResetCancelHash;
    failedLoginCount;
    lastFailedLoginAt;
    lockedUntil;
    status;
    lastLoginAt;
    lastTenantId;
    createdAt;
    updatedAt;
};
exports.Identity = Identity;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], Identity.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'email_hash', type: 'char', length: 64, unique: true }),
    __metadata("design:type", String)
], Identity.prototype, "emailHash", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'email_enc', type: 'text', transformer: email_crypto_1.emailTransformer }),
    __metadata("design:type", String)
], Identity.prototype, "email", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'password_hash', type: 'varchar', length: 255, nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "passwordHash", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'password_changed_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "passwordChangedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'must_change_password', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], Identity.prototype, "mustChangePassword", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'email_unproven', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], Identity.prototype, "emailUnproven", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'totp_secret_enc', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "totpSecretEnc", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'totp_enabled_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "totpEnabledAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'totp_recovery_codes', type: 'jsonb', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "totpRecoveryCodes", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'totp_last_step', type: 'bigint', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "totpLastStep", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'totp_reset_requested_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "totpResetRequestedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'totp_reset_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "totpResetAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'totp_reset_cancel_hash', type: 'varchar', length: 64, nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "totpResetCancelHash", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'failed_login_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Identity.prototype, "failedLoginCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_failed_login_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "lastFailedLoginAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'locked_until', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "lockedUntil", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 20, default: 'active' }),
    __metadata("design:type", String)
], Identity.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_login_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "lastLoginAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_tenant_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Identity.prototype, "lastTenantId", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Identity.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Identity.prototype, "updatedAt", void 0);
exports.Identity = Identity = __decorate([
    (0, typeorm_1.Entity)({ schema: 'public', name: 'identities' })
], Identity);
//# sourceMappingURL=identity.entity.js.map