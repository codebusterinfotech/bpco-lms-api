// SW26 Sign-in the way the client's own apps do it: an encrypted token in the address
// (/sso?t=...). The token is "<person number>;<anything>;<unix seconds>", AES-CBC with a shared
// key, the first 16 bytes of the key as IV, base64. The tokens below were made with openssl,
// not with this code, so the tests show that both read and write the same thing.
import { ssoEnabled, ssoEncKey, ssoTestPage, ssoTokenEnabled } from './sso';
import { SsoTokenError, makeSsoToken, readSsoToken } from './sso-token';

const K32 = Buffer.from('0123456789abcdef0123456789abcdef');
const K24 = Buffer.from('abcdefghijklmnopqrstuvwx');
const K16 = Buffer.from('ABCDEFGHIJKLMNOP');
const T = 1750000000; // the time inside the tokens

// openssl enc -aes-256-cbc (and -192-, -128-) -K <key> -iv <first 16 bytes of the key> -base64
const BY_OPENSSL = {
  pkcs7: 'cHuSVaQq9HhurNjlm37xYfpRzALg1/IZtpzfHETnTys=', // 12345;KK;1750000000
  key16: 'qKqHOtXvT/7/zzNI7uYfUkFLRUUrQjhfuOOl1XGHMP8=', // 777;x;1750000000
  key24: 'PX6tF5IkysHZiIy1D0gQh4lhlVxUhZSHvRm9W48MB8Y=', // 12345;KK;1750000000
  zeroPadded: 'cHuSVaQq9HhurNjlm37xYf9uyt7lKPsj58eu5jve2lA=', // 12345;KK;1750000000 and 13 zero bytes
  spacePadded: 'cHuSVaQq9HhurNjlm37xYXbyskkEdysrJTlYVo5cZtI=', // 12345;KK;1750000000 and 13 spaces
  emptyMiddle: 'wKBZMyEusBcvopPZzMQoXYOZdIuwPgSdoKTlffE5aZE=', // 12345;;1750000000
  fourParts: '9kLpBW2VrhRm4fKo15VwSSRj4PrTFixPOdbN/fnR4T7CCmLLGkIJNRg+QOBtr8rU', // SSOTEST-14;Pujya Sant;1750000000;extra
  twoParts: 'voHI8L01u61FV4745FOh1ZkVvLURTHlPQCaPaY4SPkE=', // 12345;1750000000
  badNumber: 'S78oWk+BbkinWBowgC1sn/iixYKt7NoufiqZyopXPUI=', // 12 345<b>;KK;1750000000
};

const problem = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    if (e instanceof SsoTokenError) return e.problem;
    throw e;
  }
  return 'none';
};

describe('SW26 the sign-in token of the client apps', () => {
  it('STK-U01 SW26: a token made by another tool is read: the person number and the time', () => {
    expect(readSsoToken(BY_OPENSSL.pkcs7, K32, T + 5)).toEqual({ personNumber: '12345', issuedAt: T });
    expect(readSsoToken(BY_OPENSSL.key16, K16, T)).toEqual({ personNumber: '777', issuedAt: T });
    expect(readSsoToken(BY_OPENSSL.key24, K24, T)).toEqual({ personNumber: '12345', issuedAt: T });
    expect(readSsoToken(BY_OPENSSL.emptyMiddle, K32, T)).toEqual({ personNumber: '12345', issuedAt: T });
    // More parts than three: the first is the number and the third is the time, as in the client's code.
    expect(readSsoToken(BY_OPENSSL.fourParts, K32, T)).toEqual({ personNumber: 'SSOTEST-14', issuedAt: T });
  });

  it('STK-U02 SW26: the filling at the end may be of any kind; the time keeps only its digits', () => {
    expect(readSsoToken(BY_OPENSSL.zeroPadded, K32, T)).toEqual({ personNumber: '12345', issuedAt: T });
    expect(readSsoToken(BY_OPENSSL.spacePadded, K32, T)).toEqual({ personNumber: '12345', issuedAt: T });
  });

  it('STK-U03 SW26: a token made here is the same text as the one made by the other tool', () => {
    expect(makeSsoToken('12345', K32, T, 'KK')).toBe(BY_OPENSSL.pkcs7);
    expect(makeSsoToken('777', K16, T, 'x')).toBe(BY_OPENSSL.key16);
    expect(makeSsoToken('12345', K24, T, 'KK')).toBe(BY_OPENSSL.key24);
    expect(makeSsoToken('12345', K32, T)).toBe(BY_OPENSSL.emptyMiddle);
    expect(readSsoToken(makeSsoToken('SSOTEST-7', K32, T, 'test'), K32, T + 60)).toEqual({ personNumber: 'SSOTEST-7', issuedAt: T });
  });

  it('STK-U04 SW26: a token works for 120 seconds and no longer', () => {
    expect(problem(() => readSsoToken(BY_OPENSSL.pkcs7, K32, T + 120))).toBe('none');
    expect(problem(() => readSsoToken(BY_OPENSSL.pkcs7, K32, T + 121))).toBe('expired');
    expect(problem(() => readSsoToken(BY_OPENSSL.pkcs7, K32, T + 86400))).toBe('expired');
  });

  it('STK-U05 SW26: a time far ahead is refused, and a time from long ago is too old like any other', () => {
    expect(problem(() => readSsoToken(BY_OPENSSL.pkcs7, K32, T - 120))).toBe('none'); // clocks may differ a little
    expect(problem(() => readSsoToken(BY_OPENSSL.pkcs7, K32, T - 121))).toBe('invalid'); // it would never end
    // Every token ends after 120 seconds, with no exception: no time is let in for ever.
    for (const longAgo of [T - 250000, T - 31536000, 1, 0]) {
      expect(problem(() => readSsoToken(makeSsoToken('12345', K32, longAgo, 'KK'), K32, T))).toBe('expired');
    }
  });

  it('STK-U06 SW26: anything that is not a whole, right token is refused', () => {
    const bad: Array<[string, Buffer]> = [
      [BY_OPENSSL.pkcs7, Buffer.from('ffffffffffffffffffffffffffffffff')], // another key
      [BY_OPENSSL.pkcs7.slice(0, -6), K32], // cut short
      [BY_OPENSSL.pkcs7.slice(4), K32], // the start is gone
      ['', K32],
      ['   ', K32],
      ['not a token!', K32],
      ['<script>alert(1)</script>', K32],
      ['A'.repeat(5000), K32], // far too long
      [BY_OPENSSL.twoParts, K32], // no third part, so no time
      [BY_OPENSSL.badNumber, K32], // the number has other characters
    ];
    for (const [token, key] of bad) expect(problem(() => readSsoToken(token, key, T))).toBe('invalid');
  });

  it('STK-U07 SW26: a "+" that came through an address as a space, and the URL kind of base64, are read', () => {
    const withPlus = BY_OPENSSL.fourParts; // has "+" and "/"
    expect(withPlus).toContain('+');
    expect(readSsoToken(withPlus.replace(/\+/g, ' '), K32, T).personNumber).toBe('SSOTEST-14');
    expect(readSsoToken(withPlus.replace(/\+/g, '-').replace(/\//g, '_'), K32, T).personNumber).toBe('SSOTEST-14');
    expect(readSsoToken(BY_OPENSSL.pkcs7.replace(/=+$/, ''), K32, T).personNumber).toBe('12345'); // the "=" at the end left out
  });

  describe('the settings', () => {
    const saved = { ...process.env };
    afterEach(() => {
      for (const name of ['SSO_ENC_KEY', 'SSO_API_KEY', 'SSO_TEST_PAGE', 'SSO_TEST_CODE']) process.env[name] = saved[name] ?? '';
    });

    it('STK-U08 SW26: the key counts only with 16, 24 or 32 characters; the test page needs the key, its own switch and an access code (SW41)', () => {
      process.env.SSO_API_KEY = '';
      process.env.SSO_TEST_PAGE = '';
      process.env.SSO_TEST_CODE = 'page-code-1';
      for (const off of ['', '   ', 'short', 'x'.repeat(17), 'x'.repeat(33)]) {
        process.env.SSO_ENC_KEY = off;
        expect(ssoEncKey()).toBeNull();
        expect(ssoTokenEnabled()).toBe(false);
        expect(ssoEnabled()).toBe(false);
      }
      for (const on of ['x'.repeat(16), 'x'.repeat(24), ` ${'x'.repeat(32)} `]) {
        process.env.SSO_ENC_KEY = on;
        expect(ssoEncKey()?.toString()).toBe(on.trim());
        expect(ssoTokenEnabled()).toBe(true);
        expect(ssoEnabled()).toBe(true); // learners then sign in through the app only, as with SSO_API_KEY
      }
      expect(ssoTestPage()).toBe(false); // the key alone does not open the test page
      process.env.SSO_TEST_PAGE = 'TRUE';
      expect(ssoTestPage()).toBe(true);
      for (const none of ['', '   ', 'seven77']) {
        process.env.SSO_TEST_CODE = none; // no code, or a short one: the page shows real people, so it stays closed
        expect(ssoTestPage()).toBe(false);
      }
      process.env.SSO_TEST_CODE = 'page-code-1';
      process.env.SSO_TEST_PAGE = 'yes';
      expect(ssoTestPage()).toBe(false);
      process.env.SSO_TEST_PAGE = 'true';
      process.env.SSO_ENC_KEY = '';
      expect(ssoTestPage()).toBe(false); // the switch alone does not either
      process.env.SSO_API_KEY = 'k'.repeat(32);
      expect(ssoEnabled()).toBe(true); // the first way in still counts on its own
      expect(ssoTokenEnabled()).toBe(false);
    });
  });
});
