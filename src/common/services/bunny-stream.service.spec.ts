import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { BunnyStreamService } from './bunny-stream.service';

// SEC84: a playback link is signed; on production it is never handed out unsigned.
describe('BunnyStreamService.signedEmbedUrl (SEC84)', () => {
  const VIDEO = '00000000-0000-0000-0000-000000000000';
  const make = (tokenKey: string) =>
    new BunnyStreamService({
      get: (name: string) => ({ BUNNY_STREAM_LIBRARY_ID: '123', BUNNY_STREAM_API_KEY: 'api', BUNNY_TOKEN_AUTH_KEY: tokenKey })[name],
    } as unknown as ConfigService);
  const savedEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = savedEnv;
  });

  it('with the key: token and a 12-hour expiry', () => {
    const url = new URL(make('token-key').signedEmbedUrl(VIDEO));
    const expires = Number(url.searchParams.get('expires'));
    expect(expires - Math.floor(Date.now() / 1000)).toBeGreaterThan(43190);
    expect(url.searchParams.get('token')).toBe(createHash('sha256').update(`token-key${VIDEO}${expires}`).digest('hex'));
  });

  it('production without the key: refuses instead of a permanent unsigned link', () => {
    process.env.NODE_ENV = 'production';
    expect(() => make('').signedEmbedUrl(VIDEO)).toThrow(/BUNNY_TOKEN_AUTH_KEY/);
  });

  it('local without the key: the plain link, as today', () => {
    process.env.NODE_ENV = 'development';
    expect(make('').signedEmbedUrl(VIDEO)).toBe(`https://iframe.mediadelivery.net/embed/123/${VIDEO}`);
  });
});
