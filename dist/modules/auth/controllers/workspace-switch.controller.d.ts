import { AccessTokenPayload } from '../auth.constants';
import { CentralAuthService } from '../services/central-auth.service';
import { SessionService } from '../services/session.service';
declare class SwitchWorkspaceDto {
    tenantId: string;
}
export declare class WorkspaceSwitchController {
    private readonly central;
    private readonly sessions;
    constructor(central: CentralAuthService, sessions: SessionService);
    myWorkspaces(user: AccessTokenPayload): Promise<{
        workspaces: {
            tenantId: string;
            subdomain: string;
            tenantName: string;
            tenantLogoUrl: string | null;
            primaryColor: string;
            status: string;
            current: boolean;
        }[];
    }>;
    switchWorkspace(user: AccessTokenPayload, dto: SwitchWorkspaceDto): Promise<{
        url: string;
        exchangeToken: string;
        subdomain: string;
        tenantName: string;
    }>;
}
export {};
