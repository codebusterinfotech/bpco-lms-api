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
exports.IdentityLogin = void 0;
const typeorm_1 = require("typeorm");
let IdentityLogin = class IdentityLogin {
    id;
    identityId;
    provider;
    subject;
    tenantId;
    createdAt;
    lastUsedAt;
};
exports.IdentityLogin = IdentityLogin;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], IdentityLogin.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'identity_id', type: 'uuid' }),
    __metadata("design:type", String)
], IdentityLogin.prototype, "identityId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 30 }),
    __metadata("design:type", String)
], IdentityLogin.prototype, "provider", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 255 }),
    __metadata("design:type", String)
], IdentityLogin.prototype, "subject", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'tenant_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], IdentityLogin.prototype, "tenantId", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], IdentityLogin.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_used_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], IdentityLogin.prototype, "lastUsedAt", void 0);
exports.IdentityLogin = IdentityLogin = __decorate([
    (0, typeorm_1.Entity)({ schema: 'public', name: 'identity_logins' })
], IdentityLogin);
//# sourceMappingURL=identity-login.entity.js.map