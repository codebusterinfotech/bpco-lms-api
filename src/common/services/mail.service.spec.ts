// src/common/services/mail.service.spec.ts
import { gmailClient } from './mail.service';

describe('gmailClient (which OAuth client sends Gmail)', () => {
  it('uses its own GMAIL_CLIENT_* when both are set', () => {
    expect(
      gmailClient({ GMAIL_CLIENT_ID: 'mail-id', GMAIL_CLIENT_SECRET: 'mail-secret', GOOGLE_CLIENT_ID: 'signin-id', GOOGLE_CLIENT_SECRET: 'signin-secret' }),
    ).toEqual({ id: 'mail-id', secret: 'mail-secret' });
  });

  it('falls back to the sign-in client when GMAIL_CLIENT_* is empty or half set', () => {
    const signIn = { GOOGLE_CLIENT_ID: 'signin-id', GOOGLE_CLIENT_SECRET: 'signin-secret' };
    expect(gmailClient({ ...signIn })).toEqual({ id: 'signin-id', secret: 'signin-secret' });
    expect(gmailClient({ ...signIn, GMAIL_CLIENT_ID: 'mail-id', GMAIL_CLIENT_SECRET: '' })).toEqual({ id: 'signin-id', secret: 'signin-secret' });
  });

  it('is null when no client is configured', () => {
    expect(gmailClient({})).toBeNull();
  });
});
