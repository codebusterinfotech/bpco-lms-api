import { Request, Response } from 'express';
import { InvitesService } from '../services/invites.service';
import { AcceptInviteDto } from '../dto/profile.dto';
export declare class InvitesController {
    private readonly svc;
    constructor(svc: InvitesService);
    validate(token: string): Promise<{
        invite: {
            email: string;
            userName: string;
            expiresAt: string;
            invitedBy: {
                name: string;
            };
            rolesToAssign: string[];
            existingAccount: boolean;
        };
        tenant: {
            name: string;
            subdomain: string;
            primaryColor: string | null;
        };
    }>;
    accept(token: string, dto: AcceptInviteDto, req: Request, res: Response): Promise<import("../../auth/services/auth.service").TwoFactorRequired | {
        user: import("../../auth/services/auth.service").AuthUser;
        redirectTo: string;
    }>;
}
