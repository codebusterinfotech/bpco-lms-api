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
exports.LessonExternalLink = exports.DEFAULT_LINK_BUTTON_LABEL = void 0;
const typeorm_1 = require("typeorm");
exports.DEFAULT_LINK_BUTTON_LABEL = 'Open resource';
let LessonExternalLink = class LessonExternalLink {
    lessonId;
    externalUrl;
    buttonLabel;
    shortDescription;
    createdAt;
    updatedAt;
};
exports.LessonExternalLink = LessonExternalLink;
__decorate([
    (0, typeorm_1.PrimaryColumn)({ name: 'lesson_id', type: 'uuid' }),
    __metadata("design:type", String)
], LessonExternalLink.prototype, "lessonId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'external_url', type: 'text' }),
    __metadata("design:type", String)
], LessonExternalLink.prototype, "externalUrl", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'button_label', type: 'varchar', length: 100, default: exports.DEFAULT_LINK_BUTTON_LABEL }),
    __metadata("design:type", String)
], LessonExternalLink.prototype, "buttonLabel", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'short_description', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], LessonExternalLink.prototype, "shortDescription", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonExternalLink.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonExternalLink.prototype, "updatedAt", void 0);
exports.LessonExternalLink = LessonExternalLink = __decorate([
    (0, typeorm_1.Entity)({ name: 'lesson_external_link' })
], LessonExternalLink);
//# sourceMappingURL=lesson-external-link.entity.js.map