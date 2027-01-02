export declare class EnableTwoFactorDto {
    code: string;
}
export declare class VerifyTwoFactorDto {
    challengeToken: string;
    code: string;
    trustDevice?: boolean;
}
export declare class RequestTwoFactorResetDto {
    email: string;
    password: string;
    captchaToken?: string;
}
export declare class ConfirmTwoFactorResetDto {
    email: string;
    code: string;
}
export declare class CancelTwoFactorResetDto {
    token: string;
}
export declare class SetupTwoFactorDto {
    password?: string;
}
export declare class DisableTwoFactorDto {
    password: string;
}
