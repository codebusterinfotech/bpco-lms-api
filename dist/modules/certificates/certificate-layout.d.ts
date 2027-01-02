export declare const PAGE_W = 841.89;
export declare const PAGE_H = 595.28;
export type FontKey = 'regular' | 'bold' | 'oblique';
export declare const PDF_FONT: Record<FontKey, string>;
export declare const ASCENT = 0.718;
export type LayoutItem = {
    kind: 'rect';
    x: number;
    y: number;
    w: number;
    h: number;
    stroke: string;
    lineWidth: number;
} | {
    kind: 'line';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    color: string;
    lineWidth: number;
} | {
    kind: 'text';
    text: string;
    x: number;
    y: number;
    w: number;
    align: 'left' | 'center';
    font: FontKey;
    size: number;
    color: string;
    spacing?: number;
    role: string;
} | {
    kind: 'image';
    slot: 'logo' | 'signature';
    x: number;
    y: number;
    w: number;
    h: number;
    align: 'left' | 'center';
} | {
    kind: 'qr';
    x: number;
    y: number;
    size: number;
    modules: number;
    runs: Array<[number, number, number]>;
    color: string;
    url: string;
};
export interface CertLayoutInput {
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
    hasSignatureImage: boolean;
    hasLogo: boolean;
    primaryColorHex: string;
    tenantName: string;
    verificationUrl: string;
    timeZone?: string;
}
export declare function wrapText(text: string, font: FontKey, size: number, maxW: number, maxLines: number): string[];
export declare function certDate(d: Date, timeZone?: string): string;
export declare function qrRuns(url: string): {
    modules: number;
    runs: Array<[number, number, number]>;
};
export declare const MID_TOP = 96;
export declare const MID_BOTTOM = 398;
export declare function courseLines(title: string): {
    lines: string[];
    size: number;
};
export declare const FOOTER_TOP = 405;
export declare const QR_BOX: {
    x: number;
    y: number;
    size: number;
};
export declare function buildCertificateLayout(d: CertLayoutInput): LayoutItem[];
