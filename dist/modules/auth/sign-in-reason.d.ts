import type { SignInFailReason, SignInMethod, SignInSource } from '../../entities/tenant/sign-in-event.entity';
import type { SignInEntry, SignInEventService } from '../../common/services/sign-in-event.service';
import type { IdentityService } from '../../database/identity/identity.service';
export type SignInFields = Omit<SignInEntry, 'event' | 'result' | 'reason'>;
export interface SignInVia {
    method: SignInMethod;
    source: SignInSource | null;
}
export declare function signInFailReason(err: unknown): SignInFailReason | null;
export declare function recordForPerson(events: SignInEventService, identities: IdentityService, identityId: string | null, entry: SignInEntry): Promise<void>;
export declare function nextAttemptNo(identity: {
    failedLoginCount: number;
    lockedUntil: Date | null;
}): number;
