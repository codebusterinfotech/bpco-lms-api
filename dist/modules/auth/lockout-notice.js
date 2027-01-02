"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendLockoutNotice = sendLockoutNotice;
const common_1 = require("@nestjs/common");
const async_context_1 = require("../../common/context/async-context");
const mail_templates_1 = require("../../common/services/mail-templates");
const tenant_url_1 = require("../../common/tenant-url");
const auth_constants_1 = require("./auth.constants");
const logger = new common_1.Logger('LockoutNotice');
async function sendLockoutNotice(mail, email) {
    try {
        const sub = (0, async_context_1.getContext)().subdomain || 'learn';
        await mail.send({ to: email, ...(0, mail_templates_1.accountLockedMail)((0, tenant_url_1.tenantUrl)(sub, '/forgot-password'), auth_constants_1.LOCK_DURATION_MIN) });
    }
    catch (err) {
        logger.warn(`lockout email failed: ${err.message}`);
    }
}
//# sourceMappingURL=lockout-notice.js.map