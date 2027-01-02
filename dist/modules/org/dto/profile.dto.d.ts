export declare class AcceptInviteDto {
    name?: string;
    password: string;
}
export declare class UpdateMeDto {
    name?: string;
    designation?: string | null;
    employeeId?: string | null;
    mobile?: string | null;
}
export declare class ChangePasswordDto {
    currentPassword: string;
    newPassword: string;
}
export declare class RequestPasswordChangeDto {
    method: 'link' | 'otp';
}
export declare class ConfirmPasswordOtpDto {
    otp: string;
    newPassword: string;
}
