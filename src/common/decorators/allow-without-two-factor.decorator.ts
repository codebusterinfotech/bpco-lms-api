// src/common/decorators/allow-without-two-factor.decorator.ts
import { SetMetadata } from '@nestjs/common';

export const ALLOW_WITHOUT_TWO_FACTOR_KEY = 'allowWithoutTwoFactor';

/**
 * Marks a route an admin may still use while their workspace requires 2FA
 * for admins and they have not enrolled yet (DEC-24): 2FA setup itself,
 * /me and logout. Every other authenticated route is refused with
 * 403 AUTH_2FA_SETUP_REQUIRED for such a person (JwtAuthGuard).
 */
export const AllowWithoutTwoFactor = () => SetMetadata(ALLOW_WITHOUT_TWO_FACTOR_KEY, true);
