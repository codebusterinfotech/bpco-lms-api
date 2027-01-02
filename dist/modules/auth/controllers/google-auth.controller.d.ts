import { Request, Response } from 'express';
import { GoogleAuthService } from '../services/google-auth.service';
export declare class GoogleAuthController {
    private readonly google;
    constructor(google: GoogleAuthService);
    initiate(req: Request, res: Response): Promise<void>;
    callback(code: string | undefined, state: string | undefined, req: Request, res: Response): Promise<void>;
}
