// LF46 (user 2026-11-08): a link must go to a full web address. Links without http(s)://
// ("here", "google.com", "/x") would open a broken page for learners, so the words are kept
// and the link is dropped. Full addresses keep working, opened safely in a new tab.
import { TipTapSanitizerService } from './tiptap-sanitizer.service';

describe('TipTapSanitizerService links (LF46)', () => {
  const s = new TipTapSanitizerService();
  const clean = (html: string) => s.sanitize(html, 50_000, 'content_too_large');

  it('keeps a full web address as a safe link', () => {
    expect(clean('<p><a href="https://elevityhub.com/policy">policy</a></p>')).toBe(
      '<p><a href="https://elevityhub.com/policy" target="_blank" rel="noopener noreferrer">policy</a></p>',
    );
  });

  it('drops links that are not full web addresses, keeping the words', () => {
    for (const href of ['here', 'google.com', '/courses/x', '//evil.test/x', '']) {
      const out = clean(`<p>Click <a href="${href}">here</a>.</p>`);
      expect(out).not.toContain('<a');
      expect(out).toContain('Click');
      expect(out).toContain('here');
    }
  });
});
