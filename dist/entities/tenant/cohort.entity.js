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
exports.Cohort = void 0;
const typeorm_1 = require("typeorm");
let Cohort = class Cohort {
    id;
    name;
    description;
    status;
    memberCount;
    createdBy;
    archivedBy;
    archivedAt;
    createdAt;
    updatedAt;
};
exports.Cohort = Cohort;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], Cohort.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 255 }),
    __metadata("design:type", String)
], Cohort.prototype, "name", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Cohort.prototype, "description", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 15, default: 'active' }),
    __metadata("design:type", String)
], Cohort.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'member_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Cohort.prototype, "memberCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'created_by', type: 'uuid' }),
    __metadata("design:type", String)
], Cohort.prototype, "createdBy", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'archived_by', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Cohort.prototype, "archivedBy", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'archived_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Cohort.prototype, "archivedAt", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Cohort.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Cohort.prototype, "updatedAt", void 0);
exports.Cohort = Cohort = __decorate([
    (0, typeorm_1.Entity)({ name: 'cohorts' })
], Cohort);
//# sourceMappingURL=cohort.entity.js.map