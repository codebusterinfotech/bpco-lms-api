import type { Request } from 'express';
export declare const UPLOAD_LIMITS: {
    readonly video: number;
    readonly audio: number;
    readonly pdf: number;
    readonly galleryImage: number;
    readonly courseImage: number;
    readonly lessonThumbnail: number;
    readonly tenantLogo: number;
    readonly signature: number;
    readonly lessonTextHtml: number;
};
export declare const MAX_GALLERY_UPLOAD = 20;
export type UploadKind = keyof typeof UPLOAD_LIMITS;
export declare const UPLOAD_LIMIT_KEYS: Record<UploadKind, string>;
export declare const GALLERY_FILES_KEY = "upload_limit.gallery_files_per_upload";
export declare function formatBytes(bytes: number): string;
export interface UploadLimitContext {
    maxBytes: number;
    label: string;
    maxFiles?: number;
}
export declare function uploadLimitOf(req: unknown): UploadLimitContext | undefined;
export declare function uploadOptions(opts: {
    maxBytes: number;
    label: string;
    accept: (mimetype: string) => boolean;
    typeMessage: string;
    maxFiles?: number;
}): {
    storage: any;
    limits: {
        files?: number | undefined;
        fileSize: number;
    };
    fileFilter: (req: Request, file: {
        mimetype: string;
    }, cb: (e: Error | null, ok: boolean) => void) => void;
};
export declare function assertDataUrlWithin(value: string | null | undefined, maxBytes: number, label: string): void;
export declare function tooLargeMessage(bytes: number, maxBytes: number, label: string): string;
