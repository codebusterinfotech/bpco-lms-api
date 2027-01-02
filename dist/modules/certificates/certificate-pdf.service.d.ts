import { BunnyStorageService } from '../../common/services/bunny-storage.service';
export declare const PREVIEW_SCALE = 2;
export interface CertRenderData {
    certificateIdText: string;
    title: string;
    subtitle: string | null;
    secondaryLine: string | null;
    learnerName: string;
    courseTitle: string;
    issuedAt: Date;
    expiresAt: Date | null;
    signatoryName: string | null;
    signatoryDesignation: string | null;
    signatureImagePath: string | null;
    logoImagePath?: string | null;
    primaryColorHex: string;
    tenantName: string;
    verificationUrl: string;
    timeZone?: string;
}
export declare class CertificatePdfService {
    private readonly storage;
    private readonly logger;
    constructor(storage: BunnyStorageService);
    private get remote();
    private isLocalPath;
    pdfPath(certId: string): string;
    previewPath(certId: string): string;
    signaturePath(signatoryId: string): string;
    saveSignature(signatoryId: string, data: Buffer): Promise<string>;
    private write;
    remove(keyOrPath: string): Promise<void>;
    read(keyOrPath: string): Promise<Buffer | null>;
    generateAll(d: CertRenderData): Promise<{
        pdfPath: string;
        previewPath: string;
        size: number;
    }>;
    private loadImages;
    private layout;
    renderPdf(d: CertRenderData): Promise<Buffer>;
    renderPreviewPng(d: CertRenderData): Promise<Buffer>;
}
