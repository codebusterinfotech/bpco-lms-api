import { envValidationSchema } from './env.validation';

// SEC84: on production, a Bunny Stream library without its embed token key would hand out
// permanent, unsigned video links, so the API must refuse to start. Local and test stay as they are.
describe('env validation: Bunny embed token key (SEC84)', () => {
  const STREAM = { BUNNY_STREAM_LIBRARY_ID: '123', BUNNY_STREAM_API_KEY: 'api-key' };
  /** Errors on the token key only; the rest of a real environment is not needed for this rule. */
  const keyErrors = (env: Record<string, string>) =>
    (envValidationSchema.validate(env, { abortEarly: false, allowUnknown: true }).error?.details ?? []).filter(
      (d) => d.path[0] === 'BUNNY_TOKEN_AUTH_KEY',
    );

  it('production with a Stream library and no token key: refused, with a clear message', () => {
    for (const key of [undefined, '']) {
      const env = { NODE_ENV: 'production', ...STREAM, ...(key === undefined ? {} : { BUNNY_TOKEN_AUTH_KEY: key }) };
      const errors = keyErrors(env);
      expect(errors).toHaveLength(1);
      expect(errors[0].message).toMatch(/BUNNY_TOKEN_AUTH_KEY is required/);
    }
  });

  it('production with the token key: fine', () => {
    expect(keyErrors({ NODE_ENV: 'production', ...STREAM, BUNNY_TOKEN_AUTH_KEY: 'token-key' })).toHaveLength(0);
  });

  it('production without a Stream library: the key is not needed', () => {
    expect(keyErrors({ NODE_ENV: 'production' })).toHaveLength(0);
  });

  it('development (local) with a library and no key: still allowed, as today', () => {
    expect(keyErrors({ NODE_ENV: 'development', ...STREAM, BUNNY_TOKEN_AUTH_KEY: '' })).toHaveLength(0);
  });
});

// OP141: on production, lesson files must go out as signed CDN links (SEC61). Bunny Storage without
// the CDN host and its token key would fall back to the /media/ route, which has no course check.
describe('env validation: Bunny Storage needs signed CDN links on production (OP141)', () => {
  const STORAGE = { BUNNY_STORAGE_ZONE: 'zone', BUNNY_STORAGE_KEY: 'storage-key' };
  const SIGNING = { BUNNY_STORAGE_CDN_HOST: 'files.b-cdn.net', BUNNY_STORAGE_TOKEN_KEY: 'token-key' };
  const signingErrors = (env: Record<string, string>) =>
    (envValidationSchema.validate(env, { abortEarly: false, allowUnknown: true }).error?.details ?? []).filter((d) =>
      ['BUNNY_STORAGE_CDN_HOST', 'BUNNY_STORAGE_TOKEN_KEY'].includes(String(d.path[0])),
    );

  it('production with storage and no CDN host or token key: refused, with a clear message', () => {
    for (const missing of ['BUNNY_STORAGE_CDN_HOST', 'BUNNY_STORAGE_TOKEN_KEY'] as const) {
      for (const value of [undefined, '']) {
        const env: Record<string, string> = { NODE_ENV: 'production', ...STORAGE, ...SIGNING };
        if (value === undefined) delete env[missing];
        else env[missing] = value;
        const errors = signingErrors(env);
        expect(errors).toHaveLength(1);
        expect(errors[0].message).toMatch(new RegExp(`${missing} is required on production when Bunny Storage is set`));
      }
    }
  });

  it('production with storage and both signing values: fine', () => {
    expect(signingErrors({ NODE_ENV: 'production', ...STORAGE, ...SIGNING })).toHaveLength(0);
  });

  it('production without storage: the signing values are not needed', () => {
    expect(signingErrors({ NODE_ENV: 'production' })).toHaveLength(0);
  });

  it('development (local) with storage and no signing: still allowed, as today', () => {
    expect(signingErrors({ NODE_ENV: 'development', ...STORAGE, BUNNY_STORAGE_CDN_HOST: '', BUNNY_STORAGE_TOKEN_KEY: '' })).toHaveLength(0);
  });
});
