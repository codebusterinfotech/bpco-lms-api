import { AccessTokenPayload } from '../../auth/auth.constants';
import { ProfileService } from '../services/profile.service';
import { ChangePasswordDto, ConfirmPasswordOtpDto, RequestPasswordChangeDto, UpdateMeDto } from '../dto/profile.dto';
import { PasswordResetService } from '../../auth/services/password-reset.service';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
export declare class ProfileController {
    private readonly svc;
    private readonly passwordReset;
    private readonly signInEvents;
    constructor(svc: ProfileService, passwordReset: PasswordResetService, signInEvents: SignInEventService);
    updateMe(dto: UpdateMeDto): Promise<import("../user-mapper").UserDto>;
    changePassword(dto: ChangePasswordDto, user: AccessTokenPayload): Promise<void>;
    requestPasswordChange(dto: RequestPasswordChangeDto, user: AccessTokenPayload): Promise<import("../../auth/services/password-reset.service").ResetRequestResult>;
    confirmPasswordOtp(dto: ConfirmPasswordOtpDto, user: AccessTokenPayload): Promise<void>;
}
