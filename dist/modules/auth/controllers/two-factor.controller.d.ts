import { Request, Response } from 'express';
import { IdentityService } from '../../../database/identity/identity.service';
import { AccessTokenPayload } from '../auth.constants';
import { AuthService } from '../services/auth.service';
import { TwoFactorService } from '../services/two-factor.service';
import { CancelTwoFactorResetDto, ConfirmTwoFactorResetDto, DisableTwoFactorDto, SetupTwoFactorDto, EnableTwoFactorDto, RequestTwoFactorResetDto, VerifyTwoFactorDto } from '../dto/two-factor.dto';
export declare class TwoFactorController {
    private readonly twoFactor;
    private readonly auth;
    private readonly identities;
    constructor(twoFactor: TwoFactorService, auth: AuthService, identities: IdentityService);
    verify(dto: VerifyTwoFactorDto, req: Request, res: Response): Promise<import("../services/auth.service").LoginSuccess>;
    requestReset(dto: RequestTwoFactorResetDto, req: Request): Promise<{
        message: string;
    }>;
    confirmReset(dto: ConfirmTwoFactorResetDto): Promise<{
        resetAt: string;
    }>;
    cancelReset(dto: CancelTwoFactorResetDto): Promise<{
        cancelled: true;
    }>;
    status(user: AccessTokenPayload): Promise<import("../services/two-factor.service").TwoFactorStatus>;
    setup(dto: SetupTwoFactorDto, user: AccessTokenPayload): Promise<{
        secret: string;
        uri: string;
        qrDataUrl: string;
    }>;
    enable(dto: EnableTwoFactorDto, user: AccessTokenPayload): Promise<{
        recoveryCodes: string[];
    }>;
    disable(dto: DisableTwoFactorDto, user: AccessTokenPayload): Promise<void>;
    regenerate(dto: DisableTwoFactorDto, user: AccessTokenPayload): Promise<{
        recoveryCodes: string[];
    }>;
}
