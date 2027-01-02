"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertSignInMethodAllowed = assertSignInMethodAllowed;
const common_1 = require("@nestjs/common");
const async_context_1 = require("./context/async-context");
function assertSignInMethodAllowed(method, opts = {}) {
    if (method === 'sso')
        return;
    const mode = (0, async_context_1.getContext)().tenantAuthMode;
    if (mode === 'google_only' && method !== 'google' && !opts.joiningByInvite) {
        throw new common_1.ForbiddenException({ code: 'AUTH_GOOGLE_REQUIRED', message: 'This workspace uses Google sign-in.' });
    }
    if (mode === 'password_only' && method !== 'password') {
        throw new common_1.ForbiddenException({ code: 'AUTH_PASSWORD_REQUIRED', message: 'This workspace uses password sign-in.' });
    }
}
//# sourceMappingURL=sign-in-method.js.map