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
exports.Tenant = void 0;
const typeorm_1 = require("typeorm");
let Tenant = class Tenant {
    id;
    name;
    subdomain;
    schemaName;
    kind;
    status;
    planId;
    billingCountry;
    logoUrl;
    primaryColor;
    authMode;
    expiresAt;
    deletesAt;
    trialEndsAt;
    graceEndsAt;
    pausedAt;
    pauseReason;
    maxUsers;
    storageGb;
    features;
    usersWarnedAt;
    storageWarnedAt;
    suspendedAt;
    suspendedReason;
    createdAt;
    updatedAt;
    deletedAt;
    orderId;
    purgeAfter;
    purgedAt;
    deletedName;
};
exports.Tenant = Tenant;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], Tenant.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 255 }),
    __metadata("design:type", String)
], Tenant.prototype, "name", void 0);
__decorate([
    (0, typeorm_1.Index)(),
    (0, typeorm_1.Column)({ type: 'varchar', length: 100, unique: true }),
    __metadata("design:type", String)
], Tenant.prototype, "subdomain", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'schema_name', type: 'varchar', length: 100, unique: true }),
    __metadata("design:type", String)
], Tenant.prototype, "schemaName", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 20 }),
    __metadata("design:type", String)
], Tenant.prototype, "kind", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 20, default: 'active' }),
    __metadata("design:type", String)
], Tenant.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'plan_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "planId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'billing_country', type: 'varchar', length: 2, default: 'IN' }),
    __metadata("design:type", String)
], Tenant.prototype, "billingCountry", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'logo_url', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "logoUrl", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'primary_color', type: 'varchar', length: 7, default: '#2563EB' }),
    __metadata("design:type", String)
], Tenant.prototype, "primaryColor", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'auth_mode', type: 'varchar', length: 20, default: 'both' }),
    __metadata("design:type", String)
], Tenant.prototype, "authMode", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'expires_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "expiresAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'deletes_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "deletesAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'trial_ends_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "trialEndsAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'grace_ends_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "graceEndsAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'paused_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "pausedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'pause_reason', type: 'varchar', length: 20, nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "pauseReason", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'max_users', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "maxUsers", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'storage_gb', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "storageGb", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'jsonb', default: () => "'{}'::jsonb" }),
    __metadata("design:type", Object)
], Tenant.prototype, "features", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'users_warned_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "usersWarnedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'storage_warned_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "storageWarnedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'suspended_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "suspendedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'suspended_reason', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "suspendedReason", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Tenant.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Tenant.prototype, "updatedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'deleted_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "deletedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'order_id', type: 'varchar', length: 100, nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "orderId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'purge_after', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "purgeAfter", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'purged_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "purgedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'deleted_name', type: 'varchar', length: 100, nullable: true }),
    __metadata("design:type", Object)
], Tenant.prototype, "deletedName", void 0);
exports.Tenant = Tenant = __decorate([
    (0, typeorm_1.Entity)({ schema: 'public', name: 'tenants' })
], Tenant);
//# sourceMappingURL=tenant.entity.js.map