"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.QR_BOX = exports.FOOTER_TOP = exports.MID_BOTTOM = exports.MID_TOP = exports.ASCENT = exports.PDF_FONT = exports.PAGE_H = exports.PAGE_W = void 0;
exports.wrapText = wrapText;
exports.certDate = certDate;
exports.qrRuns = qrRuns;
exports.courseLines = courseLines;
exports.buildCertificateLayout = buildCertificateLayout;
const pdfkit_1 = __importDefault(require("pdfkit"));
const QRCode = __importStar(require("qrcode"));
const time_zone_1 = require("../../common/time-zone");
exports.PAGE_W = 841.89;
exports.PAGE_H = 595.28;
exports.PDF_FONT = { regular: 'Helvetica', bold: 'Helvetica-Bold', oblique: 'Helvetica-Oblique' };
exports.ASCENT = 0.718;
const INK = '#0F172A';
const BODY = '#475569';
const SOFT = '#64748B';
const FAINT = '#94A3B8';
const RULE = '#CBD5E1';
let measurer = null;
function measure(text, font, size, spacing = 0) {
    measurer ??= new pdfkit_1.default({ autoFirstPage: false });
    return measurer.font(exports.PDF_FONT[font]).fontSize(size).widthOfString(text, { characterSpacing: spacing });
}
function wrapText(text, font, size, maxW, maxLines) {
    const words = text.trim().split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    for (const word of words) {
        const next = cur ? `${cur} ${word}` : word;
        if (measure(next, font, size) <= maxW || !cur) {
            cur = next;
            continue;
        }
        lines.push(cur);
        cur = word;
    }
    if (cur)
        lines.push(cur);
    const fitted = lines.map((l) => (measure(l, font, size) <= maxW ? l : cutToWidth(l, font, size, maxW)));
    if (fitted.length <= maxLines)
        return fitted;
    const kept = fitted.slice(0, maxLines);
    kept[maxLines - 1] = cutToWidth(`${kept[maxLines - 1]} ${fitted.slice(maxLines).join(' ')}`, font, size, maxW);
    return kept;
}
function cutToWidth(text, font, size, maxW) {
    if (measure(text, font, size) <= maxW)
        return text;
    let s = text;
    while (s.length > 1 && measure(`${s}…`, font, size) > maxW)
        s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
}
function fitOneLine(text, font, max, min, maxW) {
    for (let size = max; size >= min; size -= 1) {
        if (measure(text, font, size) <= maxW)
            return { text, size };
    }
    return { text: cutToWidth(text, font, min, maxW), size: min };
}
function certDate(d, timeZone = time_zone_1.DEFAULT_TIME_ZONE) {
    return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone });
}
function qrRuns(url) {
    const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    const runs = [];
    for (let r = 0; r < n; r++) {
        let c = 0;
        while (c < n) {
            if (!qr.modules.get(r, c)) {
                c++;
                continue;
            }
            const start = c;
            while (c < n && qr.modules.get(r, c))
                c++;
            runs.push([start, r, c - start]);
        }
    }
    return { modules: n, runs };
}
exports.MID_TOP = 96;
exports.MID_BOTTOM = 398;
function courseLines(title) {
    for (const [size, max] of [[21, 2], [18, 3], [16, 3]]) {
        const all = wrapText(title, 'bold', size, 600, 99);
        if (all.length <= max)
            return { lines: all, size };
    }
    return { lines: wrapText(title, 'bold', 16, 600, 3), size: 16 };
}
exports.FOOTER_TOP = 405;
exports.QR_BOX = { x: exports.PAGE_W - 92 - 86, y: 410, size: 86 };
const CONTENT_W = 640;
function buildCertificateLayout(d) {
    const W = exports.PAGE_W, H = exports.PAGE_H, cx = W / 2;
    const brand = /^#[0-9a-fA-F]{6}$/.test(d.primaryColorHex ?? '') ? d.primaryColorHex : INK;
    const items = [];
    const left = (W - CONTENT_W) / 2;
    const center = (text, y, font, size, color, role, spacing) => {
        items.push({ kind: 'text', text, x: left, y, w: CONTENT_W, align: 'center', font, size, color, role, spacing });
    };
    items.push({ kind: 'rect', x: 24, y: 24, w: W - 48, h: H - 48, stroke: brand, lineWidth: 6 });
    items.push({ kind: 'rect', x: 36, y: 36, w: W - 72, h: H - 72, stroke: brand, lineWidth: 1 });
    if (d.hasLogo)
        items.push({ kind: 'image', slot: 'logo', x: 58, y: 52, w: 120, h: 46, align: 'left' });
    const tenant = fitOneLine(d.tenantName.toUpperCase(), 'bold', 13, 9, 420);
    center(tenant.text, 66, 'bold', tenant.size, brand, 'tenant', 2);
    const midStart = items.length;
    let y = 0;
    for (const line of wrapText(d.title || 'Certificate of Completion', 'bold', 34, CONTENT_W, 2)) {
        center(line, y, 'bold', 34, brand, 'title');
        y += 40;
    }
    items.push({ kind: 'line', x1: cx - 32, y1: y + 6, x2: cx + 32, y2: y + 6, color: brand, lineWidth: 2 });
    y += 24;
    center('AWARDED TO', y, 'bold', 9.5, FAINT, 'awarded', 2);
    y += 20;
    const name = fitOneLine(d.learnerName, 'bold', 32, 20, CONTENT_W);
    center(name.text, y, 'bold', name.size, INK, 'learner');
    y += name.size + 10;
    items.push({ kind: 'line', x1: cx - 170, y1: y, x2: cx + 170, y2: y, color: RULE, lineWidth: 1 });
    y += 12;
    if (d.subtitle?.trim()) {
        for (const line of wrapText(d.subtitle, 'regular', 13.5, CONTENT_W, 2)) {
            center(line, y, 'regular', 13.5, BODY, 'subtitle');
            y += 18;
        }
        y += 4;
    }
    const course = courseLines(d.courseTitle);
    for (const line of course.lines) {
        center(line, y, 'bold', course.size, brand, 'course');
        y += Math.round(course.size * 1.24);
    }
    if (d.secondaryLine?.trim()) {
        y += 2;
        center(wrapText(d.secondaryLine, 'oblique', 11.5, CONTENT_W, 1)[0], y, 'oblique', 11.5, SOFT, 'secondary');
        y += 14;
    }
    const shift = exports.MID_TOP + Math.max(0, (exports.MID_BOTTOM - exports.MID_TOP - y) / 2);
    for (const it of items.slice(midStart)) {
        if (it.kind === 'text')
            it.y += shift;
        else if (it.kind === 'line') {
            it.y1 += shift;
            it.y2 += shift;
        }
    }
    const fy = exports.FOOTER_TOP + 52;
    items.push({ kind: 'text', text: certDate(d.issuedAt, d.timeZone), x: 92, y: fy + 6, w: 200, align: 'left', font: 'bold', size: 12, color: INK, role: 'issued' });
    items.push({ kind: 'text', text: 'DATE OF ISSUE', x: 92, y: fy + 24, w: 200, align: 'left', font: 'bold', size: 8, color: FAINT, spacing: 1.2, role: 'issued-label' });
    if (d.expiresAt) {
        items.push({ kind: 'text', text: `Valid until ${certDate(d.expiresAt, d.timeZone)}`, x: 92, y: fy + 38, w: 220, align: 'left', font: 'regular', size: 9, color: SOFT, role: 'expires' });
    }
    if (d.signatoryName || d.hasSignatureImage) {
        if (d.hasSignatureImage)
            items.push({ kind: 'image', slot: 'signature', x: cx - 85, y: fy - 48, w: 170, h: 44, align: 'center' });
        items.push({ kind: 'line', x1: cx - 110, y1: fy, x2: cx + 110, y2: fy, color: RULE, lineWidth: 1 });
        if (d.signatoryName) {
            const sig = fitOneLine(d.signatoryName, 'bold', 12, 9, 260);
            items.push({ kind: 'text', text: sig.text, x: cx - 130, y: fy + 6, w: 260, align: 'center', font: 'bold', size: sig.size, color: INK, role: 'signatory' });
        }
        if (d.signatoryDesignation) {
            const des = fitOneLine(d.signatoryDesignation, 'regular', 9, 7, 260);
            items.push({ kind: 'text', text: des.text, x: cx - 130, y: fy + 22, w: 260, align: 'center', font: 'regular', size: des.size, color: SOFT, role: 'designation' });
        }
    }
    const qr = qrRuns(d.verificationUrl);
    items.push({ kind: 'qr', x: exports.QR_BOX.x, y: exports.QR_BOX.y, size: exports.QR_BOX.size, modules: qr.modules, runs: qr.runs, color: INK, url: d.verificationUrl });
    items.push({ kind: 'text', text: 'SCAN TO VERIFY', x: exports.QR_BOX.x - 20, y: exports.QR_BOX.y + exports.QR_BOX.size + 6, w: exports.QR_BOX.size + 40, align: 'center', font: 'bold', size: 7, color: FAINT, spacing: 1, role: 'qr-label' });
    center(`Certificate ID: ${d.certificateIdText}`, H - 74, 'regular', 9, SOFT, 'cert-id');
    center(cutToWidth(`Verify at ${d.verificationUrl}`, 'regular', 7.5, 420), H - 60, 'regular', 7.5, FAINT, 'verify-url');
    return items;
}
//# sourceMappingURL=certificate-layout.js.map