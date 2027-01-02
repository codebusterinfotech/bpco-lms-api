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
exports.IdentityPasswordResetToken = void 0;
const typeorm_1 = require("typeorm");
let IdentityPasswordResetToken = class IdentityPasswordResetToken {
    id;
    identityId;
    tokenHash;
    expiresAt;
    usedAt;
    createdAt;
};
exports.IdentityPasswordResetToken = IdentityPasswordResetToken;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], IdentityPasswordResetToken.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'identity_id', type: 'uuid' }),
    __metadata("design:type", String)
], IdentityPasswordResetToken.prototype, "identityId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'token_hash', type: 'varchar', length: 255, unique: true }),
    __metadata("design:type", String)
], IdentityPasswordResetToken.prototype, "tokenHash", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'expires_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], IdentityPasswordResetToken.prototype, "expiresAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'used_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], IdentityPasswordResetToken.prototype, "usedAt", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], IdentityPasswordResetToken.prototype, "createdAt", void 0);
exports.IdentityPasswordResetToken = IdentityPasswordResetToken = __decorate([
    (0, typeorm_1.Entity)({ schema: 'public', name: 'identity_password_reset_tokens' })
], IdentityPasswordResetToken);
//# sourceMappingURL=identity-password-reset-token.entity.js.map