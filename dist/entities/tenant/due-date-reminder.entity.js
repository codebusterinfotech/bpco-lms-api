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
exports.DueDateReminder = void 0;
const typeorm_1 = require("typeorm");
let DueDateReminder = class DueDateReminder {
    id;
    enrolmentId;
    reminderType;
    sentAt;
};
exports.DueDateReminder = DueDateReminder;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], DueDateReminder.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'enrolment_id', type: 'uuid' }),
    __metadata("design:type", String)
], DueDateReminder.prototype, "enrolmentId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'reminder_type', type: 'varchar', length: 20 }),
    __metadata("design:type", String)
], DueDateReminder.prototype, "reminderType", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'sent_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], DueDateReminder.prototype, "sentAt", void 0);
exports.DueDateReminder = DueDateReminder = __decorate([
    (0, typeorm_1.Entity)({ name: 'due_date_reminders' })
], DueDateReminder);
//# sourceMappingURL=due-date-reminder.entity.js.map