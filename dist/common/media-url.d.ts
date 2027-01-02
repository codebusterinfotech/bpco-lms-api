export declare const SAFE_KEY: RegExp;
export declare function cdnSigning(): {
    host: string;
    tokenKey: string;
} | null;
export declare function mediaKeyOf(stored: string | null | undefined): string | null;
export declare function ownedByCurrentWorkspace(key: string): boolean;
export declare function linkExpiry(nowMs?: number): number;
export declare function signCdnLink(host: string, tokenKey: string, key: string, expires: number): string;
export declare function servedMediaUrl(stored: string | null | undefined, nowMs?: number): string | null;
