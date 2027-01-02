export declare const AUDIT_CATEGORIES: string[];
export declare class AuditLogsQueryDto {
    category?: string;
    q?: string;
    from?: string;
    to?: string;
    page?: number;
    page_size?: number;
    user_id?: string;
}
export declare const SIGN_IN_RESULTS: string[];
export declare const SIGN_IN_GROUPS: Record<string, string[]>;
export declare class SignInEventsQueryDto {
    event?: string;
    group?: string;
    result?: string;
    user_id?: string;
    q?: string;
    from?: string;
    to?: string;
    page?: number;
    page_size?: number;
}
