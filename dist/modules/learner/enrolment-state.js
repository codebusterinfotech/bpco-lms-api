"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isPastValidity = isPastValidity;
function isPastValidity(enrolment) {
    return enrolment.status === 'completed' && !!enrolment.expiresAt && enrolment.expiresAt.getTime() < Date.now();
}
//# sourceMappingURL=enrolment-state.js.map