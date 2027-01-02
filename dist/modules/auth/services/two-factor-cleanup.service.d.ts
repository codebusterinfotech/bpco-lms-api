import { IdentityService } from '../../../database/identity/identity.service';
import { TwoFactorService } from './two-factor.service';
export declare class TwoFactorCleanupService {
    private readonly identities;
    private readonly twoFactor;
    private readonly logger;
    private running;
    constructor(identities: IdentityService, twoFactor: TwoFactorService);
    run(): Promise<number>;
}
