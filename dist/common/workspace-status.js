"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AllowWhenPaused = exports.ALLOW_WHEN_PAUSED_KEY = exports.WORKSPACE_ADMIN_ROLES = exports.PAUSE_REASONS = void 0;
exports.dataRetentionDays = dataRetentionDays;
exports.billingUrl = billingUrl;
exports.effectiveStatus = effectiveStatus;
exports.workspaceBlock = workspaceBlock;
exports.assertWorkspaceOpen = assertWorkspaceOpen;
const common_1 = require("@nestjs/common");
const async_context_1 = require("./context/async-context");
const brand_1 = require("./brand");
exports.PAUSE_REASONS = ['trial_ended', 'payment_due', 'cancelled', 'refunded'];
exports.WORKSPACE_ADMIN_ROLES = ['tenant_admin', 'super_admin'];
function dataRetentionDays() {
    const n = Number(process.env.DATA_RETENTION_DAYS);
    return Number.isFinite(n) && n > 0 ? n : 30;
}
function billingUrl() {
    return process.env.PORTAL_BILLING_URL || 'https://account.elevityhub.com/billing';
}
function effectiveStatus(t) {
    if (t.status === 'read_only')
        return 'paused';
    if (t.expiresAt && t.expiresAt < new Date() && ['trial', 'active', 'grace'].includes(t.status))
        return 'paused';
    return t.status;
}
function workspaceBlock(status, roles) {
    if (status === 'suspended') {
        return { code: 'TENANT_SUSPENDED', message: (0, brand_1.brandText)('This workspace is suspended. Contact ElevityHub support.') };
    }
    if (status === 'paused' && !roles.some((r) => exports.WORKSPACE_ADMIN_ROLES.includes(r))) {
        return { code: 'TENANT_PAUSED', message: 'This workspace is paused. Please contact your company admin.' };
    }
    return null;
}
function assertWorkspaceOpen(roles) {
    const block = workspaceBlock((0, async_context_1.getContext)().tenantStatus, roles);
    if (block)
        throw new common_1.ForbiddenException(block);
}
exports.ALLOW_WHEN_PAUSED_KEY = 'allowWhenPaused';
const AllowWhenPaused = () => (0, common_1.SetMetadata)(exports.ALLOW_WHEN_PAUSED_KEY, true);
exports.AllowWhenPaused = AllowWhenPaused;
//# sourceMappingURL=workspace-status.js.map