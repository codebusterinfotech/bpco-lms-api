export type SsoTokenProblem = 'invalid' | 'expired';
export declare class SsoTokenError extends Error {
    readonly problem: SsoTokenProblem;
    constructor(problem: SsoTokenProblem);
}
export declare function readSsoToken(token: string, key: Buffer, nowSec: number): {
    personNumber: string;
    issuedAt: number;
};
export declare function makeSsoToken(personNumber: string, key: Buffer, nowSec: number, middle?: string): string;
