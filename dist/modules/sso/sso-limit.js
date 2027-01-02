"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.refuseOverLimit = refuseOverLimit;
exports.countBadTry = countBadTry;
const common_1 = require("@nestjs/common");
const sso_1 = require("../../common/sso");
async function refuseOverLimit(redis, counter, res) {
    if (Number((await redis.get(counter)) ?? 0) < sso_1.SSO_BAD_KEY_LIMIT)
        return;
    const ttl = Math.max(1, await redis.ttl(counter));
    const minutes = Math.ceil(ttl / 60);
    res.setHeader('Retry-After', String(ttl));
    throw new common_1.HttpException({
        statusCode: common_1.HttpStatus.TOO_MANY_REQUESTS,
        code: 'AUTH_RATE_LIMITED',
        message: `Too many attempts, try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
        details: { retryAfterSec: ttl },
    }, common_1.HttpStatus.TOO_MANY_REQUESTS);
}
async function countBadTry(redis, counter) {
    if ((await redis.incr(counter)) === 1)
        await redis.expire(counter, sso_1.SSO_BAD_KEY_WINDOW_SEC);
}
//# sourceMappingURL=sso-limit.js.map