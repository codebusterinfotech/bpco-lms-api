export declare const IMAGE_MAX_EDGE: {
    readonly gallery: 2400;
    readonly textImage: 1600;
    readonly courseCover: 1920;
    readonly squareThumb: 800;
};
export type ImageKind = keyof typeof IMAGE_MAX_EDGE;
export declare const WEBP_QUALITY = 80;
export declare const IMAGE_UNREADABLE_MESSAGE = "This picture could not be read. Please save it again as JPG or PNG and upload it.";
export declare const MAX_INPUT_PIXELS = 100000000;
export declare const IMAGE_TOO_LARGE_MESSAGE = "This picture is too large (more than 100 megapixels). Please make it smaller and upload it again.";
export declare function assertImagePixels(meta: {
    width?: number;
    height?: number;
}): void;
export declare function optimiseImage(input: Buffer, kind: ImageKind): Promise<Buffer>;
export declare function optimiseImageDataUrl<T extends string | null | undefined>(value: T, kind: ImageKind): Promise<T | string>;
