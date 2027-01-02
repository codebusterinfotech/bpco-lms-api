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
exports.CohortMember = void 0;
const typeorm_1 = require("typeorm");
let CohortMember = class CohortMember {
    id;
    cohortId;
    userId;
    addedBy;
    addedAt;
};
exports.CohortMember = CohortMember;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], CohortMember.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'cohort_id', type: 'uuid' }),
    __metadata("design:type", String)
], CohortMember.prototype, "cohortId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_id', type: 'uuid' }),
    __metadata("design:type", String)
], CohortMember.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'added_by', type: 'uuid' }),
    __metadata("design:type", String)
], CohortMember.prototype, "addedBy", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'added_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], CohortMember.prototype, "addedAt", void 0);
exports.CohortMember = CohortMember = __decorate([
    (0, typeorm_1.Entity)({ name: 'cohort_members' })
], CohortMember);
//# sourceMappingURL=cohort-member.entity.js.map