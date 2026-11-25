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
