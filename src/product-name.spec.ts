// src/product-name.spec.ts
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, resolve } from 'path';

// The product is "ElevityHub", one word (user 2026-10-29), and pages link to the
// website instead of "#". A source check: mails, the 2FA app label, the verify and
// health pages and the API docs title must not go back to the old name.
const ROOT = resolve(__dirname, '..');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
const source = [...files(join(ROOT, 'src')), ...files(join(ROOT, 'scripts')), ...files(join(ROOT, 'sql'))].filter(
  (f) =>
    /\.(ts|sql)$/.test(f) &&
    !f.endsWith('.spec.ts') &&
    // The rename migration has to name the old value.
    !f.endsWith('1840000000000-product-name-elevityhub.ts'),
);

describe('product name and links', () => {
  it('no "Elevity Hub" (any case) in API code, scripts or SQL', () => {
    expect(source.filter((f) => /elevity hub/i.test(readFileSync(f, 'utf-8')))).toEqual([]);
  });

  it('no href="#" placeholder links in server-rendered pages', () => {
    expect(source.filter((f) => readFileSync(f, 'utf-8').includes('href="#"'))).toEqual([]);
  });
});
