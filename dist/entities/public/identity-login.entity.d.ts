export type IdentityLoginProvider = 'google' | 'saml' | 'oidc' | 'microsoft';
export declare class IdentityLogin {
    id: string;
    identityId: string;
    provider: IdentityLoginProvider;
    subject: string;
    tenantId: string | null;
    createdAt: Date;
    lastUsedAt: Date | null;
}
