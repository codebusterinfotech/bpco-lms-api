export type WorkspaceStatus = 'trial' | 'active' | 'grace' | 'paused' | 'suspended' | 'deleted';
export type PauseReason = 'trial_ended' | 'payment_due' | 'cancelled' | 'refunded';
export declare const PAUSE_REASONS: PauseReason[];
export declare const WORKSPACE_ADMIN_ROLES: string[];
export declare function dataRetentionDays(): number;
export declare function billingUrl(): string;
export declare function effectiveStatus(t: {
    status: string;
    expiresAt?: Date | null;
}): WorkspaceStatus;
export declare function workspaceBlock(status: string | undefined, roles: string[]): {
    code: 'TENANT_SUSPENDED' | 'TENANT_PAUSED';
    message: string;
} | null;
export declare function assertWorkspaceOpen(roles: string[]): void;
export declare const ALLOW_WHEN_PAUSED_KEY = "allowWhenPaused";
export declare const AllowWhenPaused: () => import("@nestjs/common").CustomDecorator<string>;
