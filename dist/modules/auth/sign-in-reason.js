"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.signInFailReason = signInFailReason;
exports.recordForPerson = recordForPerson;
exports.nextAttemptNo = nextAttemptNo;
const common_1 = require("@nestjs/common");
const logger = new common_1.Logger('SignInEvents');
function signInFailReason(err) {
    if (!(err instanceof common_1.HttpException))
        return null;
    const body = err.getResponse();
    const code = typeof body === 'object' ? body?.code : undefined;
    switch (code) {
        case 'AUTH_ACCOUNT_DEACTIVATED':
            return 'deactivated';
        case 'AUTH_INVITE_PENDING':
            return 'invite_pending';
        case 'AUTH_ACCOUNT_LOCKED':
        case 'AUTH_ACCOUNT_DISABLED':
            return 'locked';
        case 'TENANT_PAUSED':
        case 'TENANT_SUSPENDED':
            return 'workspace_blocked';
        case 'AUTH_GOOGLE_REQUIRED':
        case 'AUTH_PASSWORD_REQUIRED':
        case 'AUTH_SSO_REQUIRED':
            return 'wrong_auth_method';
        case 'AUTH_CAPTCHA_REQUIRED':
        case 'AUTH_CAPTCHA_FAILED':
            return 'captcha';
        default:
            return null;
    }
}
async function recordForPerson(events, identities, identityId, entry) {
    try {
        const where = identityId ? await identities.memberSchemas(identityId) : [];
        if (where.length)
            await events.recordInEach(entry, where);
        else
            await events.recordPlatform(entry);
    }
    catch (err) {
        logger.error(`sign-in event write failed: ${err.message}`);
    }
}
function nextAttemptNo(identity) {
    return identity.lockedUntil && identity.lockedUntil <= new Date() ? 1 : (identity.failedLoginCount ?? 0) + 1;
}
//# sourceMappingURL=sign-in-reason.js.map