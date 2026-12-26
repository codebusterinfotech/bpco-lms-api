// src/common/context/async-context.ts
import { AsyncLocalStorage } from 'async_hooks';

export interface RequestContext {
  tenantId?: string;
  tenantSchema?: string;
  subdomain?: string;
  /** Status that applies now (BP-1.7): trial | active | grace | paused | suspended. */
  tenantStatus?: string;
  /** The workspace's sign-in setting: both | password_only | google_only (DEC-26). */
  tenantAuthMode?: string;
  userId?: string;
  /** The signed-in person's roles now (set by JwtAuthGuard); saved on audit rows (OP71). */
  roles?: string[];
  /** How the current session was signed in (set by JwtAuthGuard). */
  authMethod?: 'password' | 'google' | 'sso';
  /** Who is calling, for the audit log. */
  ip?: string;
  userAgent?: string;
  requestId: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function getContext(): RequestContext {
  const ctx = requestContext.getStore();
  if (!ctx) {
    throw new Error('Request context not initialized. Is the middleware wired?');
  }
  return ctx;
}

/**
 * SEC93 (L2): the workspace id for filters on shared public tables. Throws when missing, because
 * TypeORM silently drops a filter whose value is undefined (it would then match every workspace).
 */
export function ctxTenantId(): string {
  const id = getContext().tenantId;
  if (!id) throw new Error('No tenant in context. This change requires tenant scope.');
  return id;
}

export function getTenantSchemaOrThrow(): string {
  const ctx = getContext();
  if (!ctx.tenantSchema) {
    throw new Error('No tenant in context. This endpoint requires tenant scope.');
  }
  return ctx.tenantSchema;
}

