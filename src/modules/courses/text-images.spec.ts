// LF40: images inside text lessons on DEV/prod, where files are shown through signed CDN
// links (SEC61). The link the editor was given maps back to its stored key, and on open the
// stored address becomes a fresh signed link (HTML-escaped).
import { requestContext } from '../../common/context/async-context';
import { textImageKey, withServedImages } from './text-images';

const T = '11111111-2222-3333-4444-555555555555';
const KEY = `t/${T}/text-images/abc.png`;
const inWorkspace = <R>(fn: () => R): R => requestContext.run({ tenantId: T } as never, fn);

describe('Text lesson images (LF40)', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });
  const cdnOn = (host = 'media.example.com') => {
    process.env.BUNNY_STORAGE_CDN_HOST = host;
    process.env.BUNNY_STORAGE_TOKEN_KEY = 'secret-key';
  };

  it('finds the stored key in every address form, including a signed link on our own CDN host', () => {
    cdnOn();
    expect(textImageKey(`/api/v1/media/${KEY}`)).toBe(KEY);
    expect(textImageKey(`https://zone.b-cdn.net/${KEY}`)).toBe(KEY);
    expect(textImageKey(`/uploads/${KEY}`)).toBe(KEY);
    expect(textImageKey(`https://media.example.com/${KEY}?token=abc&expires=123`)).toBe(KEY);
    expect(textImageKey('https://evil.example.com/x.png')).toBeNull();
    expect(textImageKey('data:image/png;base64,AAAA')).toBeNull();
  });

  it('on open, a stored address becomes a fresh signed link, escaped for HTML; other images stay as they are', () => {
    cdnOn('files.b-cdn.net');
    const stored = `https://files.b-cdn.net/${KEY}`;
    const html = `<p>Hi</p><img src="${stored}" alt="Pic"><img src="/uploads/other.png">`;
    const out = inWorkspace(() => withServedImages(html, [stored]));
    expect(out).toMatch(/<img src="https:\/\/files\.b-cdn\.net\/t\/[^"]+\/abc\.png\?token=[^"&]+&amp;expires=\d+" alt="Pic">/);
    expect(out).toContain('<img src="/uploads/other.png">');
  });
});
