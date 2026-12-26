// src/common/sign-in-method.ts
import { ForbiddenException } from '@nestjs/common';
import { getContext } from './context/async-context';

/**
 * The workspace's sign-in setting (DEC-26: both | password_only | google_only), checked
 * where every session is made, so no way in can skip it: password, Google, the move
 * from app. or another workspace, the 2FA code (SEC47).
 *
 * The one written exception: accepting an invite on a Google-only workspace. The invite
 * page asks for a password (no Google option), and the invite link already proves the
 * email, so that first session is allowed; every later sign-in there must be Google.
 */
export function assertSignInMethodAllowed(method: 'password' | 'google' | 'sso', opts: { joiningByInvite?: boolean } = {}): void {
  // SW17: sign-in from the client's own app is its own way in; this setting is about password and Google.
  if (method === 'sso') return;
  const mode = getContext().tenantAuthMode;
  if (mode === 'google_only' && method !== 'google' && !opts.joiningByInvite) {
    throw new ForbiddenException({ code: 'AUTH_GOOGLE_REQUIRED', message: 'This workspace uses Google sign-in.' });
  }
  if (mode === 'password_only' && method !== 'password') {
    throw new ForbiddenException({ code: 'AUTH_PASSWORD_REQUIRED', message: 'This workspace uses password sign-in.' });
  }
}
