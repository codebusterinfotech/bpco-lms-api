"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requestContext = void 0;
exports.getContext = getContext;
exports.ctxTenantId = ctxTenantId;
exports.getTenantSchemaOrThrow = getTenantSchemaOrThrow;
const async_hooks_1 = require("async_hooks");
exports.requestContext = new async_hooks_1.AsyncLocalStorage();
function getContext() {
    const ctx = exports.requestContext.getStore();
    if (!ctx) {
        throw new Error('Request context not initialized. Is the middleware wired?');
    }
    return ctx;
}
function ctxTenantId() {
    const id = getContext().tenantId;
    if (!id)
        throw new Error('No tenant in context. This change requires tenant scope.');
    return id;
}
function getTenantSchemaOrThrow() {
    const ctx = getContext();
    if (!ctx.tenantSchema) {
        throw new Error('No tenant in context. This endpoint requires tenant scope.');
    }
    return ctx.tenantSchema;
}
//# sourceMappingURL=async-context.js.map