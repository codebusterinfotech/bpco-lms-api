import { SsoLoginLink, SsoService } from './sso.service';
declare class SsoLoginLinkDto {
    email: string;
}
export declare class SsoController {
    private readonly sso;
    constructor(sso: SsoService);
    loginLink(dto: SsoLoginLinkDto): Promise<SsoLoginLink>;
}
export {};
