"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkUnlockDate = checkUnlockDate;
const common_1 = require("@nestjs/common");
const time_zone_1 = require("../../common/time-zone");
function checkUnlockDate(day) {
    if (day === null || day === undefined || day === '')
        return null;
    if (!(0, time_zone_1.isCalendarDay)(day)) {
        throw new common_1.BadRequestException({ error: { code: 'invalid_unlock_date', message: 'Unlock date must be a real date like 2026-12-31.' } });
    }
    return day;
}
//# sourceMappingURL=unlock-date.js.map