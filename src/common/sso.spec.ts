// src/common/sso.spec.ts: the SSO setting and the "learners only through the app" rule (SW17).
import { ForbiddenException } from '@nestjs/common';
import { envValidationSchema } from '../config/env.validation';
import { assertSsoRule, learnerOnly, ssoApiKey, ssoBadKeyCounter, ssoEnabled, ssoKeepSignedIn } from './sso';

describe('SW17 SSO setting', () => {
  const before = process.env.SSO_API_KEY;
  afterEach(() => {
    process.env.SSO_API_KEY = before ?? '';
    process.env.SSO_KEEP_SIGNED_IN = '';
  });

  it('SSO-U01 SW17: empty or short key means off; 32 characters or more means on', () => {
    process.env.SSO_API_KEY = '';
    expect(ssoEnabled()).toBe(false);
    expect(ssoApiKey()).toBeNull();
    process.env.SSO_API_KEY = 'a'.repeat(31);
    expect(ssoEnabled()).toBe(false);
    process.env.SSO_API_KEY = `  ${'a'.repeat(32)}  `;
    expect(ssoEnabled()).toBe(true);
    expect(ssoApiKey()).toBe('a'.repeat(32));
  });

  it('SSO-U02 SW17: only a person with no role but learner counts as learner only', () => {
    expect(learnerOnly(['learner'])).toBe(true);
    expect(learnerOnly([])).toBe(true);
    expect(learnerOnly(['learner', 'manager'])).toBe(false);
    expect(learnerOnly(['tenant_admin', 'learner'])).toBe(false);
  });

  it('SSO-U03 SW17: with SSO on a learner gets a session by SSO only; other roles and SSO off are untouched', () => {
    process.env.SSO_API_KEY = 'k'.repeat(40);
    expect(() => assertSsoRule(['learner'], 'password')).toThrow(ForbiddenException);
    expect(() => assertSsoRule(['learner'], 'google')).toThrow(ForbiddenException);
    expect(() => assertSsoRule(['learner'], 'sso')).not.toThrow();
    expect(() => assertSsoRule(['learner', 'instructor'], 'password')).not.toThrow();
    process.env.SSO_API_KEY = '';
    expect(() => assertSsoRule(['learner'], 'password')).not.toThrow();
  });

  it('SSO-U04 SW17: the wrong-key counter is per address', () => {
    expect(ssoBadKeyCounter('10.0.0.1')).toBe('sso:badkey:10.0.0.1');
  });

  it('SSO-U05 SW17: an SSO session is a short one unless the setting says "true"', () => {
    process.env.SSO_KEEP_SIGNED_IN = '';
    expect(ssoKeepSignedIn()).toBe(false);
    process.env.SSO_KEEP_SIGNED_IN = 'yes';
    expect(ssoKeepSignedIn()).toBe(false);
    process.env.SSO_KEEP_SIGNED_IN = ' TRUE ';
    expect(ssoKeepSignedIn()).toBe(true);
  });

  it('SSO-U06 SW17: a key shorter than 32 characters stops the start; empty or long passes; the session setting takes true, false or empty', () => {
    const errors = (env: Record<string, string>) =>
      (envValidationSchema.validate(env, { abortEarly: false, allowUnknown: true }).error?.details ?? []).filter((d) =>
        ['SSO_API_KEY', 'SSO_KEEP_SIGNED_IN'].includes(String(d.path[0])),
      );
    expect(errors({})).toHaveLength(0);
    expect(errors({ SSO_API_KEY: '' })).toHaveLength(0);
    expect(errors({ SSO_API_KEY: 'k'.repeat(32) })).toHaveLength(0);
    const short = errors({ SSO_API_KEY: 'k'.repeat(31) });
    expect(short).toHaveLength(1);
    expect(short[0].message).toMatch(/32 characters or more/);
    expect(errors({ SSO_KEEP_SIGNED_IN: 'true' })).toHaveLength(0);
    expect(errors({ SSO_KEEP_SIGNED_IN: 'False' })).toHaveLength(0);
    expect(errors({ SSO_KEEP_SIGNED_IN: '' })).toHaveLength(0);
    expect(errors({ SSO_KEEP_SIGNED_IN: 'maybe' })).toHaveLength(1);
  });
});
