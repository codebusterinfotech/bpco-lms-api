// src/common/tenant-url.ts

/**
 * Base domain the tenant-facing apps are served from.
 *
 * Every environment runs the same code against a different domain — dev is
 * `demo.dev.elevityhub.com`, production is `demo.elevityhub.com` — so link
 * building has to be configurable. Hardcoding `elevityhub.com` meant every
 * invite and password-reset mail sent from a non-production environment pointed
 * at the production host.
 *
 * Set TENANT_APP_DOMAIN per environment (e.g. `dev.elevityhub.com`); it
 * defaults to the production domain so existing deployments are unaffected.
 */
export function tenantAppDomain(): string {
  return (process.env.TENANT_APP_DOMAIN || 'elevityhub.com').replace(/^\.+|\.+$/g, '');
}

/**
 * Absolute URL on a tenant's subdomain.
 *
 * @param subdomain tenant subdomain, e.g. 'demo'
 * @param path      absolute path including any query, e.g. '/accept-invite?token=…'
 */
export function tenantUrl(subdomain: string, path: string): string {
  return `https://${subdomain}.${tenantAppDomain()}${path}`;
}

/**
 * The common sign-in address (DEC-20, DEC-32), e.g. https://app.elevityhub.com.
 * Google always returns here (DEC-26). CENTRAL_APP_URL overrides it, e.g.
 * http://app.localtest.me:4200 for local dev.
 */
export function centralAppUrl(): string {
  return (process.env.CENTRAL_APP_URL || `https://app.${tenantAppDomain()}`).replace(/\/+$/, '');
}

/**
 * A workspace address in the same form as the central one (scheme and port
 * kept), for browser redirects from app. back into a workspace.
 */
export function workspaceUrlFromCentral(subdomain: string, path: string): string {
  const url = new URL(centralAppUrl());
  url.hostname = url.hostname.replace(/^app\./, `${subdomain}.`);
  return `${url.origin}${path}`;
}
