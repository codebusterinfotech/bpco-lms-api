export interface TotpEnrolment {
    secret: string;
    uri: string;
    qrDataUrl: string;
}
export declare class TotpService {
    private readonly logger;
    private readonly epochTolerance;
    createEnrolment(email: string, issuer: string): Promise<TotpEnrolment>;
    encryptSeed(secret: string): string;
    verify(code: string, encryptedSeed: string): Promise<{
        valid: boolean;
        step: number;
    }>;
    generateRecoveryCodes(): {
        plain: string[];
        hashed: string[];
    };
    hashRecoveryCode(code: string): string;
    consumeRecoveryCode(code: string, stored: string[]): string[] | null;
}
