"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setAuthCookies = setAuthCookies;
exports.setAccessCookie = setAccessCookie;
exports.clearAuthCookies = clearAuthCookies;
const auth_constants_1 = require("./auth.constants");
function baseOptions() {
    return {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
    };
}
function setAuthCookies(res, accessToken, refreshToken, opts) {
    setAccessCookie(res, accessToken, opts.persistent);
    res.cookie(auth_constants_1.REFRESH_COOKIE, refreshToken, {
        ...baseOptions(),
        ...(opts.persistent ? { maxAge: Math.max(0, opts.sessionExpiresAt.getTime() - Date.now()) } : {}),
    });
}
function setAccessCookie(res, accessToken, persistent) {
    res.cookie(auth_constants_1.ACCESS_COOKIE, accessToken, {
        ...baseOptions(),
        ...(persistent ? { maxAge: (0, auth_constants_1.accessTtlMs)() } : {}),
    });
}
function clearAuthCookies(res) {
    res.clearCookie(auth_constants_1.ACCESS_COOKIE, { path: '/' });
    res.clearCookie(auth_constants_1.REFRESH_COOKIE, { path: '/' });
}
//# sourceMappingURL=cookies.js.map