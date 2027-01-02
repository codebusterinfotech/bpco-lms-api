import { TwoFactorService } from '../auth/services/two-factor.service';
declare class ApproveResetDto {
    email: string;
    reason: string;
}
export declare class InternalIdentitiesController {
    private readonly twoFactor;
    constructor(twoFactor: TwoFactorService);
    approve(dto: ApproveResetDto): Promise<{
        approved: true;
    }>;
}
export {};
