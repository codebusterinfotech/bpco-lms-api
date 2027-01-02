import { RawBodyRequest } from '@nestjs/common';
import { Request } from 'express';
import { VideoStatusService } from '../services/video-status.service';
export declare function bunnySignatureValid(raw: Buffer | undefined, key: string, h: {
    version?: string;
    algorithm?: string;
    signature?: string;
}): boolean;
export declare class BunnyWebhookController {
    private readonly videoStatus;
    private readonly logger;
    constructor(videoStatus: VideoStatusService);
    bunnyStream(req: RawBodyRequest<Request>, version?: string, algorithm?: string, signature?: string): Promise<{
        ok: true;
    }>;
}
