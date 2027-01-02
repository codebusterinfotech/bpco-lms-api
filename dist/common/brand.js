"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRODUCT_NAME = void 0;
exports.brandName = brandName;
exports.displayName = displayName;
exports.brandText = brandText;
exports.PRODUCT_NAME = 'ElevityHub';
function brandName() {
    return (process.env.BRAND_NAME ?? '').trim() || null;
}
function displayName() {
    return brandName() ?? exports.PRODUCT_NAME;
}
function brandText(text) {
    const name = brandName();
    if (!name)
        return text;
    const article = (an) => (/^[aeiou]/i.test(name) ? an : an.slice(0, 1));
    return text
        .replace(/\b(an) ElevityHub\b/gi, (_all, an) => `${article(an)} ${name}`)
        .replace(/ElevityHub/g, () => name);
}
//# sourceMappingURL=brand.js.map