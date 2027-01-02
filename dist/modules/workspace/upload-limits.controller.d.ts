import { UploadLimitsDto, UploadLimitsService } from './upload-limits.service';
export declare class UploadLimitsController {
    private readonly limits;
    constructor(limits: UploadLimitsService);
    get(): Promise<UploadLimitsDto>;
}
