// SEC61 / DEC-76: stored lesson files get a signed CDN link that runs out, only for the
// workspace that owns them; without the CDN settings the checked /media/ route stays.
import { createHash } from 'crypto';
import { requestContext } from './context/async-context';
import { linkExpiry, mediaKeyOf, servedMediaUrl, signCdnLink } from './media-url';

const T = '11111111-2222-3333-4444-555555555555';
const OTHER = '99999999-2222-3333-4444-555555555555';
const KEY = `t/${T}/pdf/abc.pdf`;
const inWorkspace = <R>(fn: () => R): R => requestContext.run({ tenantId: T } as never, fn);

describe('Signed lesson file links (SEC61)', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });
  const cdnOn = () => {
    process.env.BUNNY_STORAGE_CDN_HOST = 'files.b-cdn.net';
    process.env.BUNNY_STORAGE_TOKEN_KEY = 'secret-key';
  };

  it('reads the key from every stored form, and nothing else', () => {
    expect(mediaKeyOf(`/api/v1/media/${KEY}`)).toBe(KEY);
    expect(mediaKeyOf(`https://old-zone.b-cdn.net/${KEY}`)).toBe(KEY);
    expect(mediaKeyOf(KEY)).toBe(KEY);
    expect(mediaKeyOf('data:image/png;base64,AAAA')).toBeNull();
    expect(mediaKeyOf('/uploads/t/x/pdf/a.pdf')).toBeNull();
    expect(mediaKeyOf('https://example.com/a.pdf')).toBeNull();
    expect(mediaKeyOf(`/api/v1/media/t/${T}/../x.pdf`)).toBeNull();
  });

  it('a link lasts 2 to 3 hours and stays the same within the hour', () => {
    const at = Date.UTC(2026, 10, 3, 10, 5, 0);
    expect(linkExpiry(at)).toBe(Date.UTC(2026, 10, 3, 13, 0, 0) / 1000);
    expect(linkExpiry(at + 50 * 60_000)).toBe(linkExpiry(at));
    expect(linkExpiry(Date.UTC(2026, 10, 3, 11, 0, 0))).toBe(Date.UTC(2026, 10, 3, 13, 0, 0) / 1000);
  });

  it('signs with Bunny token authentication: Base64URL(SHA-256(key + path + expires))', () => {
    const url = signCdnLink('files.b-cdn.net', 'secret-key', KEY, 1_800_000_000);
    const token = createHash('sha256').update(`secret-key/${KEY}1800000000`).digest('base64')
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(url).toBe(`https://files.b-cdn.net/${KEY}?token=${token}&expires=1800000000`);
    expect(token).not.toMatch(/[+/=]/);
  });

  it('with the CDN set up: a file of this workspace gets a signed CDN link', () => {
    cdnOn();
    const url = inWorkspace(() => servedMediaUrl(`/api/v1/media/${KEY}`, Date.UTC(2026, 10, 3, 10, 5)));
    expect(url).toMatch(new RegExp(`^https://files\\.b-cdn\\.net/${KEY}\\?token=[A-Za-z0-9_-]+&expires=${Date.UTC(2026, 10, 3, 13) / 1000}$`));
  });

  it("with the CDN set up: another workspace's file is never signed", () => {
    cdnOn();
    const key = `t/${OTHER}/pdf/abc.pdf`;
    expect(inWorkspace(() => servedMediaUrl(`/api/v1/media/${key}`))).toBe(`/api/v1/media/${key}`);
    expect(servedMediaUrl(`/api/v1/media/${KEY}`)).toBe(`/api/v1/media/${KEY}`); // no workspace at all
  });

  it('without the CDN (or with only half of its settings): the checked /media/ route', () => {
    expect(inWorkspace(() => servedMediaUrl(`https://old-zone.b-cdn.net/${KEY}`))).toBe(`/api/v1/media/${KEY}`);
    process.env.BUNNY_STORAGE_CDN_HOST = 'files.b-cdn.net';
    expect(inWorkspace(() => servedMediaUrl(KEY))).toBe(`/api/v1/media/${KEY}`);
  });

  it('anything that is not a stored file is returned as it is', () => {
    cdnOn();
    expect(inWorkspace(() => servedMediaUrl('data:image/png;base64,AAAA'))).toBe('data:image/png;base64,AAAA');
    expect(inWorkspace(() => servedMediaUrl('/uploads/t/x/pdf/a.pdf'))).toBe('/uploads/t/x/pdf/a.pdf');
    expect(servedMediaUrl(null)).toBeNull();
  });
});
