export declare class TipTapSanitizerService {
    private readonly config;
    constructor();
    sanitize(input: string, maxBytes: number, code: 'content_too_large' | 'description_too_large', imageSrc?: (src: string) => string | null): string;
    toPlainText(html: string): string;
}
