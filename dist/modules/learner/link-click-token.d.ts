export declare const LINK_CLICK_TTL_MS: number;
export interface LinkClick {
    s: string;
    e: string;
    l: string;
    u: string;
    x: number;
}
export declare function signLinkClick(c: Omit<LinkClick, 'x'>, nowMs?: number): string;
export declare function readLinkClick(token: string, nowMs?: number): {
    claims: LinkClick;
    expired: boolean;
} | null;
