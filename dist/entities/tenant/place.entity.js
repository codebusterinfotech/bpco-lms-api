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
exports.Place = exports.PLACE_TYPES = void 0;
const typeorm_1 = require("typeorm");
exports.PLACE_TYPES = ['department', 'region', 'zone', 'xetra', 'mandal'];
let Place = class Place {
    id;
    type;
    kind;
    name;
    nameG;
    wing;
    parentId;
    lft;
    rgt;
    isPrMandal;
    regNo;
    printOrder;
    createdAt;
    updatedAt;
};
exports.Place = Place;
__decorate([
    (0, typeorm_1.PrimaryColumn)({ type: 'int' }),
    __metadata("design:type", Number)
], Place.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 20 }),
    __metadata("design:type", String)
], Place.prototype, "type", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 40 }),
    __metadata("design:type", String)
], Place.prototype, "kind", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 160 }),
    __metadata("design:type", String)
], Place.prototype, "name", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'name_g', type: 'varchar', length: 160, nullable: true }),
    __metadata("design:type", Object)
], Place.prototype, "nameG", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 10 }),
    __metadata("design:type", String)
], Place.prototype, "wing", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'parent_id', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], Place.prototype, "parentId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'int' }),
    __metadata("design:type", Number)
], Place.prototype, "lft", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'int' }),
    __metadata("design:type", Number)
], Place.prototype, "rgt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'is_pr_mandal', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], Place.prototype, "isPrMandal", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'reg_no', type: 'varchar', length: 40, nullable: true }),
    __metadata("design:type", Object)
], Place.prototype, "regNo", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'print_order', type: 'numeric', nullable: true }),
    __metadata("design:type", Object)
], Place.prototype, "printOrder", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Place.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Place.prototype, "updatedAt", void 0);
exports.Place = Place = __decorate([
    (0, typeorm_1.Entity)({ name: 'place_master' })
], Place);
//# sourceMappingURL=place.entity.js.map