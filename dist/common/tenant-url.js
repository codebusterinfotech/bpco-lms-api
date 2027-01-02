"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.tenantAppDomain = tenantAppDomain;
exports.tenantUrl = tenantUrl;
exports.centralAppUrl = centralAppUrl;
exports.workspaceUrlFromCentral = workspaceUrlFromCentral;
exports.workspaceAddress = workspaceAddress;
const single_workspace_1 = require("./single-workspace");
function tenantAppDomain() {
    return (process.env.TENANT_APP_DOMAIN || 'elevityhub.com').replace(/^\.+|\.+$/g, '');
}
function tenantUrl(subdomain, path) {
    const site = (0, single_workspace_1.singleSiteUrl)();
    if (site)
        return `${site}${path}`;
    return `https://${subdomain}.${tenantAppDomain()}${path}`;
}
function centralAppUrl() {
    const site = (0, single_workspace_1.singleSiteUrl)();
    if (site)
        return site;
    return (process.env.CENTRAL_APP_URL || `https://app.${tenantAppDomain()}`).replace(/\/+$/, '');
}
function workspaceUrlFromCentral(subdomain, path) {
    const site = (0, single_workspace_1.singleSiteUrl)();
    if (site)
        return `${site}${path}`;
    const url = new URL(centralAppUrl());
    url.hostname = url.hostname.replace(/^app\./, `${subdomain}.`);
    return `${url.origin}${path}`;
}
function workspaceAddress(subdomain) {
    const site = (0, single_workspace_1.singleSiteUrl)();
    if (site)
        return new URL(site).host;
    return `${subdomain}.${tenantAppDomain()}`;
}
//# sourceMappingURL=tenant-url.js.map