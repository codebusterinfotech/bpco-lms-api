export declare const INTERNAL_HEADERS: {
    readonly keyId: "x-elevity-key-id";
    readonly timestamp: "x-elevity-timestamp";
    readonly requestId: "x-elevity-request-id";
    readonly signature: "x-elevity-signature";
};
export declare const INTERNAL_WINDOW_SEC = 300;
export declare function canonicalRequest(method: string, path: string, timestamp: string, requestId: string, body: Buffer | string): string;
export declare function signCanonical(secret: string, canonical: string): string;
export declare function signaturesMatch(a: string, b: string): boolean;
export declare function signInternalRequest(input: {
    method: string;
    path: string;
    body?: string;
    keyId: string;
    secret: string;
    now?: number;
    requestId?: string;
}): Record<string, string>;
export declare function parseKeys(raw: string | undefined): Map<string, string>;
export interface JumpPayload {
    w: string;
    e: string;
    i?: string;
    x: number;
    n: string;
}
export declare function signJumpToken(keyId: string, secret: string, payload: JumpPayload): string;
export declare function verifyJumpToken(token: string, keys: Map<string, string>, nowSec?: number): {
    ok: true;
    payload: JumpPayload;
} | {
    ok: false;
    reason: 'malformed' | 'unknown_key' | 'bad_signature' | 'expired';
};
