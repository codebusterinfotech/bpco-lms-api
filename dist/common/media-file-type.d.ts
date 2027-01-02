export declare const MEDIA_TYPES: Record<string, string>;
export type MediaKind = 'videos' | 'audio' | 'pdf' | 'gallery';
export declare function mediaExtension(b: Buffer, kind: MediaKind): string | null;
