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

// SEC87: a failed storage lookup is not "no original file". Read as 0, it let the declared size be
// confirmed for good; now it is a Bunny hiccup and the size is asked again on the next run.
describe('BunnyStreamService.videoSizes (SEC87)', () => {
  const VIDEO = '00000000-0000-0000-0000-000000000000';
  const service = new BunnyStreamService({
    get: (name: string) => ({ BUNNY_STREAM_LIBRARY_ID: '123', BUNNY_STREAM_API_KEY: 'api' })[name],
  } as unknown as ConfigService);
  let fetchSpy: jest.SpyInstance;
  const answers = (storageStatus: number, storageBody: object = {}) => {
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (url) =>
      String(url).endsWith('/storage')
        ? new Response(JSON.stringify(storageBody), { status: storageStatus })
        : new Response(JSON.stringify({ status: 4, storageSize: 36_000_000 }), { status: 200 }),
    );
  };
  afterEach(() => fetchSpy.mockRestore());

  it('the original size when Bunny gives it', async () => {
    answers(200, { data: { originals: 3_000_000 } });
    await expect(service.videoSizes(VIDEO)).resolves.toEqual({ original: 3_000_000, total: 36_000_000, ready: true });
  });

  it.each([500, 502, 503, 429])('storage lookup answers %s: throws, so the size is not confirmed now', async (status) => {
    answers(status);
    await expect(service.videoSizes(VIDEO)).rejects.toThrow(/storage lookup failed/);
  });

  it('any other answer (a library without originals): 0, as today', async () => {
    answers(404);
    await expect(service.videoSizes(VIDEO)).resolves.toEqual({ original: 0, total: 36_000_000, ready: true });
  });
});
