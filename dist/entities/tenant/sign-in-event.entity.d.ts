export type SignInEventType = 'sign_in' | 'account_locked' | 'sign_out' | 'sign_out_all' | 'session_ended' | 'password_reset_requested' | 'password_reset' | 'password_change_code_sent' | 'password_changed' | 'two_factor_verify' | 'two_factor_setup' | 'two_factor_enabled' | 'two_factor_disabled' | 'recovery_codes_new' | 'two_factor_reset_requested' | 'two_factor_reset_confirmed' | 'two_factor_reset_cancelled' | 'two_factor_reset_approved' | 'two_factor_reset_done';
export type SignInResult = 'success' | 'failed';
export type SignInFailReason = 'wrong_password' | 'no_user' | 'locked' | 'wrong_auth_method' | 'google_email_mismatch' | 'captcha' | 'deactivated' | 'invite_pending' | 'workspace_blocked' | 'wrong_code' | 'expired_code' | 'token_reuse';
export type SignInMethod = 'password' | 'google' | 'portal' | 'switch' | 'code' | 'recovery_code' | 'link' | 'sso';
export type SignInSource = 'workspace' | 'central';
export declare class SignInEvent {
    id: string;
    occurredAt: Date;
    userId: string | null;
    emailMasked: string | null;
    emailHash: string | null;
    event: SignInEventType;
    result: SignInResult;
    reason: SignInFailReason | string | null;
    method: SignInMethod | null;
    source: SignInSource | null;
    attemptNo: number | null;
    sessionId: string | null;
    ipAddress: string | null;
    userAgent: string | null;
    details: Record<string, unknown> | null;
}
