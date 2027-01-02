import { Response } from 'express';
export declare function setAuthCookies(res: Response, accessToken: string, refreshToken: string, opts: {
    persistent: boolean;
    sessionExpiresAt: Date;
}): void;
export declare function setAccessCookie(res: Response, accessToken: string, persistent: boolean): void;
export declare function clearAuthCookies(res: Response): void;
