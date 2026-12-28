// OP182 (DEC-222 answer 3a): the signed address an External link button opens.
import { LINK_CLICK_TTL_MS, readLinkClick, signLinkClick } from './link-click-token';

describe('link click token (OP182)', () => {
  const claims = { s: 'tenant_a', e: 'enr-1', l: 'les-1', u: 'user-1' };
  let saved: string | undefined;
  beforeAll(() => {
    saved = process.env.JWT_ACCESS_SECRET;
    process.env.JWT_ACCESS_SECRET = 'unit-test-secret';
  });
  afterAll(() => {
    process.env.JWT_ACCESS_SECRET = saved;
  });

  it('LC-01 reads back what was signed, not expired, for 12 hours', () => {
    const now = Date.now();
    const t = signLinkClick(claims, now);
    expect(readLinkClick(t, now + LINK_CLICK_TTL_MS - 1)).toEqual({ claims: { ...claims, x: now + LINK_CLICK_TTL_MS }, expired: false });
    expect(readLinkClick(t, now + LINK_CLICK_TTL_MS + 1)?.expired).toBe(true);
  });

  it('LC-02 any change to the body or the signature, or another secret, is refused', () => {
    const t = signLinkClick(claims);
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ ...claims, u: 'someone-else', x: Date.now() + 1000 })).toString('base64url');
    expect(readLinkClick(`${forged}.${sig}`)).toBeNull();
    const other = sig.endsWith('A') ? 'B' : 'A'; // always another letter: 1 signature in 16 ends in 'A'
    expect(readLinkClick(`${body}.${sig.slice(0, -1)}${other}`)).toBeNull();
    expect(readLinkClick(`${body}.${sig}.extra`)).toBeNull();
    expect(readLinkClick('')).toBeNull();
    process.env.JWT_ACCESS_SECRET = 'another-secret';
    expect(readLinkClick(t)).toBeNull();
    process.env.JWT_ACCESS_SECRET = 'unit-test-secret';
  });
});
