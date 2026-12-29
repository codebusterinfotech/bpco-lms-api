// src/common/brand.ts
//
// SW60 The name people read (client copy). With BRAND_NAME=<client> every email, message, the
// authenticator app label and the health page say the client's name in place of "ElevityHub".
// Empty = the normal product. The texts in the code keep saying ElevityHub; they pass through
// brandText() once, on the way out. The apps have the same in `core/brand/brand.ts`.

/** The product's own name, as the texts in the code write it. */
export const PRODUCT_NAME = 'ElevityHub';

/** The client's name, or null for the normal product. Read on every call. */
export function brandName(): string | null {
  return (process.env.BRAND_NAME ?? '').trim() || null;
}

/** The name people read: the client's, else ElevityHub. */
export function displayName(): string {
  return brandName() ?? PRODUCT_NAME;
}

/** A text with the client's name in place of ElevityHub ("an ElevityHub login" becomes "a BPCO login"). */
export function brandText(text: string): string {
  const name = brandName();
  if (!name) return text;
  const article = (an: string) => (/^[aeiou]/i.test(name) ? an : an.slice(0, 1));
  return text
    .replace(/\b(an) ElevityHub\b/gi, (_all, an: string) => `${article(an)} ${name}`)
    .replace(/ElevityHub/g, () => name);
}
