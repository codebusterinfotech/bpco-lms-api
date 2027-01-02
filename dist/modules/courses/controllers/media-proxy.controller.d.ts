import { Request, Response } from 'express';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';
export declare class MediaProxyController {
    private readonly storage;
    constructor(storage: BunnyStorageService);
    get(req: Request, res: Response): Promise<void>;
}
