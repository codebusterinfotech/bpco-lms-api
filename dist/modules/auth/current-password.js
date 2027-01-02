"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.currentPasswordWrong = currentPasswordWrong;
exports.assertCurrentPassword = assertCurrentPassword;
const common_1 = require("@nestjs/common");
function currentPasswordWrong() {
    return new common_1.UnauthorizedException({ code: 'PASSWORD_CURRENT_WRONG', message: 'Current password is incorrect.' });
}
async function assertCurrentPassword(identities, passwords, identity, password) {
    if (identities.isLocked(identity)) {
        throw new common_1.ForbiddenException({
            code: 'AUTH_ACCOUNT_LOCKED',
            message: 'Too many wrong passwords. Please try again later.',
            details: { lockedUntil: identity.lockedUntil ? identity.lockedUntil.toISOString() : null, lockReason: 'failed_logins' },
        });
    }
    if (!identity.passwordHash)
        throw currentPasswordWrong();
    if (!(await passwords.compare(password, identity.passwordHash))) {
        await identities.recordFailedPassword(identity.id);
        throw currentPasswordWrong();
    }
}
//# sourceMappingURL=current-password.js.map