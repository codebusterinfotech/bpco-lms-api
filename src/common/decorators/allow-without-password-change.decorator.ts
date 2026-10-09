// src/common/decorators/allow-without-password-change.decorator.ts
import { SetMetadata } from '@nestjs/common';

export const ALLOW_WITHOUT_PASSWORD_CHANGE_KEY = 'allowWithoutPasswordChange';

/**
 * Marks a route a person may still use while their admin-set password must be
 * changed (BP-1.3, DEC-21): changing the password itself, /me and logout.
 * Every other authenticated route is refused with
 * 403 AUTH_PASSWORD_CHANGE_REQUIRED for such a person (JwtAuthGuard).
 */
export const AllowWithoutPasswordChange = () => SetMetadata(ALLOW_WITHOUT_PASSWORD_CHANGE_KEY, true);
