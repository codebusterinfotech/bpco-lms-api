"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isTakenBack = exports.TAKEN_BACK_SQL = void 0;
exports.TAKEN_BACK_SQL = `(e.status = 'cancelled' AND e.source_type = 'audience' AND e.cancelled_by IS NULL)`;
const isTakenBack = (e) => e.status === 'cancelled' && e.sourceType === 'audience' && !e.cancelledBy;
exports.isTakenBack = isTakenBack;
//# sourceMappingURL=taken-back.js.map