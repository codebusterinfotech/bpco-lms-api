import type { Response } from 'express';
import { AccessTokenPayload } from '../auth/auth.constants';
import { LearnerCertificatesService } from './learner-certificates.service';
export declare class LearnerCertificatesController {
    private readonly svc;
    constructor(svc: LearnerCertificatesService);
    list(u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        certificates: any;
        total: any;
        counts_by_status: Record<string, number>;
    }>;
    download(u: AccessTokenPayload, certId: string, res: Response): Promise<void>;
    preview(u: AccessTokenPayload, certId: string, res: Response): Promise<void>;
}
