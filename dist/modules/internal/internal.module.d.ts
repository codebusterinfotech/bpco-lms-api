import { Request } from 'express';
export declare class InternalController {
    ping(req: Request & {
        internalAuth?: {
            keyId: string;
        };
    }): {
        ok: boolean;
        keyId: string | undefined;
    };
}
export declare class InternalModule {
}
