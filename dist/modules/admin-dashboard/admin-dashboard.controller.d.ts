import { AccessTokenPayload } from '../auth/auth.constants';
import { AdminDashboardService } from './admin-dashboard.service';
import type { DashboardSummary } from './dashboard.types';
export declare class AdminDashboardController {
    private readonly svc;
    constructor(svc: AdminDashboardService);
    getSummary(u: AccessTokenPayload): Promise<DashboardSummary>;
    refresh(u: AccessTokenPayload): Promise<void>;
    hideSetup(u: AccessTokenPayload): Promise<void>;
}
