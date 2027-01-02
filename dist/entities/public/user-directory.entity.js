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
exports.UserDirectory = void 0;
const typeorm_1 = require("typeorm");
const email_crypto_1 = require("../../common/crypto/email-crypto");
let UserDirectory = class UserDirectory {
    id;
    email;
    emailHash;
    identityId;
    tenantId;
    tenantUserId;
    status;
    createdAt;
    updatedAt;
};
exports.UserDirectory = UserDirectory;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], UserDirectory.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'email_enc', type: 'text', transformer: email_crypto_1.emailTransformer }),
    __metadata("design:type", String)
], UserDirectory.prototype, "email", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'email_hash', type: 'char', length: 64 }),
    __metadata("design:type", String)
], UserDirectory.prototype, "emailHash", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'identity_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], UserDirectory.prototype, "identityId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'tenant_id', type: 'uuid' }),
    __metadata("design:type", String)
], UserDirectory.prototype, "tenantId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'tenant_user_id', type: 'uuid' }),
    __metadata("design:type", String)
], UserDirectory.prototype, "tenantUserId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 20, default: 'active' }),
    __metadata("design:type", String)
], UserDirectory.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], UserDirectory.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], UserDirectory.prototype, "updatedAt", void 0);
exports.UserDirectory = UserDirectory = __decorate([
    (0, typeorm_1.Entity)({ schema: 'public', name: 'user_directory' })
], UserDirectory);
//# sourceMappingURL=user-directory.entity.js.map