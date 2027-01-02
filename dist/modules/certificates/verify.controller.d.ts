import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { CertificatePdfService } from './certificate-pdf.service';
export declare class VerifyController {
    private readonly ds;
    private readonly pdf;
    constructor(ds: DataSource, pdf: CertificatePdfService);
    verifyData(certId: string, res: Response): Promise<void>;
    private lookup;
    previewImage(certId: string, res: Response): Promise<void>;
}
