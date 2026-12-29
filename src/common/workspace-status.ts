// src/common/workspace-status.ts
//
// What each workspace status allows (BP-1.7, DEC-3, DEC-16, GL-10).
import { ForbiddenException, SetMetadata } from '@nestjs/common';
import { getContext } from './context/async-context';
import { brandText } from './brand';

export type WorkspaceStatus = 'trial' | 'active' | 'grace' | 'paused' | 'suspended' | 'deleted';
export type PauseReason = 'trial_ended' | 'payment_due' | 'cancelled' | 'refunded';
export const PAUSE_REASONS: PauseReason[] = ['trial_ended', 'payment_due', 'cancelled', 'refunded'];

/** Only the workspace admin may still sign in while paused, to choose a plan (DEC-3). */
export const WORKSPACE_ADMIN_ROLES = ['tenant_admin', 'super_admin'];

/** Days a paused workspace's data is kept before deletion (DEC-3 / DEC-16, setting). */
export function dataRetentionDays(): number {
  const n = Number(process.env.DATA_RETENTION_DAYS);
  return Number.isFinite(n) && n > 0 ? n : 30;
}

/** Where "Choose a plan" goes (customer portal, Phase 5). Setting. */
export function billingUrl(): string {
  return process.env.PORTAL_BILLING_URL || 'https://account.elevityhub.com/billing';
}

/**
 * The status that applies right now. Old `read_only`, and a sandbox / demo
 * past its `expires_at`, count as paused.
 */
export function effectiveStatus(t: { status: string; expiresAt?: Date | null }): WorkspaceStatus {
  if (t.status === 'read_only') return 'paused';
  if (t.expiresAt && t.expiresAt < new Date() && ['trial', 'active', 'grace'].includes(t.status)) return 'paused';
  return t.status as WorkspaceStatus;
}

/** Why this person cannot use the workspace now, or null when they can. */
export function workspaceBlock(
  status: string | undefined,
  roles: string[],
): { code: 'TENANT_SUSPENDED' | 'TENANT_PAUSED'; message: string } | null {
  if (status === 'suspended') {
    return { code: 'TENANT_SUSPENDED', message: brandText('This workspace is suspended. Contact ElevityHub support.') };
  }
  if (status === 'paused' && !roles.some((r) => WORKSPACE_ADMIN_ROLES.includes(r))) {
    return { code: 'TENANT_PAUSED', message: 'This workspace is paused. Please contact your company admin.' };
  }
  return null;
}

/** Refuses a sign-in / renewal for this person in the current workspace (before any session exists). */
export function assertWorkspaceOpen(roles: string[]): void {
  const block = workspaceBlock(getContext().tenantStatus, roles);
  if (block) throw new ForbiddenException(block);
}

export const ALLOW_WHEN_PAUSED_KEY = 'allowWhenPaused';
/**
 * A route the workspace admin may still use while the workspace is paused:
 * /me, sign-out and the workspace status (the "Workspace paused" page).
 * Everything else answers 403 TENANT_PAUSED_ADMIN for them (BP-1.7, Q2 a).
 */
export const AllowWhenPaused = () => SetMetadata(ALLOW_WHEN_PAUSED_KEY, true);
