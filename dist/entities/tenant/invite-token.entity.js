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
exports.InviteToken = void 0;
const typeorm_1 = require("typeorm");
let InviteToken = class InviteToken {
    id;
    userId;
    tokenHash;
    tokenLookupHash;
    expiresAt;
    usedAt;
    invalidatedAt;
    createdAt;
    createdBy;
};
exports.InviteToken = InviteToken;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], InviteToken.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_id', type: 'uuid' }),
    __metadata("design:type", String)
], InviteToken.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'token_hash', type: 'varchar', length: 255 }),
    __metadata("design:type", String)
], InviteToken.prototype, "tokenHash", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'token_lookup_hash', type: 'varchar', length: 64 }),
    __metadata("design:type", String)
], InviteToken.prototype, "tokenLookupHash", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'expires_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], InviteToken.prototype, "expiresAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'used_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], InviteToken.prototype, "usedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'invalidated_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], InviteToken.prototype, "invalidatedAt", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], InviteToken.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'created_by', type: 'uuid' }),
    __metadata("design:type", String)
], InviteToken.prototype, "createdBy", void 0);
exports.InviteToken = InviteToken = __decorate([
    (0, typeorm_1.Entity)({ name: 'invite_tokens' })
], InviteToken);
//# sourceMappingURL=invite-token.entity.js.map