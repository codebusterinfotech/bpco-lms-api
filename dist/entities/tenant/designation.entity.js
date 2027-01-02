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
exports.Designation = void 0;
const typeorm_1 = require("typeorm");
let Designation = class Designation {
    id;
    name;
    gShortcode;
    dgName;
    hierarchy;
    createdAt;
    updatedAt;
};
exports.Designation = Designation;
__decorate([
    (0, typeorm_1.PrimaryColumn)({ type: 'int' }),
    __metadata("design:type", Number)
], Designation.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 120 }),
    __metadata("design:type", String)
], Designation.prototype, "name", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'g_shortcode', type: 'varchar', length: 40, nullable: true }),
    __metadata("design:type", Object)
], Designation.prototype, "gShortcode", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'dg_name', type: 'varchar', length: 160 }),
    __metadata("design:type", String)
], Designation.prototype, "dgName", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'numeric' }),
    __metadata("design:type", String)
], Designation.prototype, "hierarchy", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Designation.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Designation.prototype, "updatedAt", void 0);
exports.Designation = Designation = __decorate([
    (0, typeorm_1.Entity)({ name: 'designations' })
], Designation);
//# sourceMappingURL=designation.entity.js.map