import { ConfigService } from '@nestjs/config';
export interface StoredObject {
    key: string;
    url: string;
}
export declare class BunnyStorageService {
    private readonly logger;
    private readonly zone;
    private readonly key;
    private readonly host;
    private readonly cdnHost;
    constructor(config: ConfigService);
    get configured(): boolean;
    publicUrl(key: string): string;
    fetchObject(key: string, range?: string): Promise<Response>;
    upload(key: string, data: Buffer, contentType: string): Promise<StoredObject>;
    removeFolder(prefix: string): Promise<boolean>;
    removeChecked(key: string): Promise<boolean>;
    removeResult(key: string): Promise<{
        ok: boolean;
        error?: string;
    }>;
    remove(key: string): Promise<void>;
}
