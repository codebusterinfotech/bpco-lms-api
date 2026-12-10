// src/modules/certificates/certificate-layout.ts
// -----------------------------------------------------------------------------
// OP114 (user 2026-11-25, 2a): ONE certificate design, ONE source. This file decides
// every line of the certificate (text, position, size, colour, line breaks, QR) on
// an A4-landscape page in PDF points. Both outputs are drawn from it:
//   - the PDF (pdfkit, certificate-pdf.service renderPdf)
//   - the preview PNG (SVG -> sharp, renderPreviewPng), which the learner
//     Certificate details page and the public verify page both show.
// To change the design, change it here only.
//
// Line breaks are measured with pdfkit's own Helvetica metrics, so the PNG breaks
// lines exactly where the PDF does (the PNG does not wrap text by itself).
// OP112: a real QR code to the verify link, drawn as vector squares in both.
// OP113: the footer has fixed space; long names shrink and long course titles wrap
// to at most 2 lines, so nothing can run off the card.
// -----------------------------------------------------------------------------
import PDFDocument from 'pdfkit';
import * as QRCode from 'qrcode';
import { DEFAULT_TIME_ZONE } from '../../common/time-zone';

export const PAGE_W = 841.89; // A4 landscape, points
export const PAGE_H = 595.28;

export type FontKey = 'regular' | 'bold' | 'oblique';
export const PDF_FONT: Record<FontKey, string> = { regular: 'Helvetica', bold: 'Helvetica-Bold', oblique: 'Helvetica-Oblique' };
/** Helvetica ascender (AFM 718/1000): pdfkit puts the baseline at top + 0.718 * size. */
export const ASCENT = 0.718;

export type LayoutItem =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; stroke: string; lineWidth: number }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; lineWidth: number }
  /** One already-broken line of text. `y` is the TOP of the line (pdfkit convention). */
  | { kind: 'text'; text: string; x: number; y: number; w: number; align: 'left' | 'center'; font: FontKey; size: number; color: string; spacing?: number; role: string }
  /** Stored image (logo / signature) fitted inside the box, centred. */
  | { kind: 'image'; slot: 'logo' | 'signature'; x: number; y: number; w: number; h: number; align: 'left' | 'center' }
  /** QR squares: each run is [col, row, length] of dark modules in a row. */
  | { kind: 'qr'; x: number; y: number; size: number; modules: number; runs: Array<[number, number, number]>; color: string; url: string };

export interface CertLayoutInput {
  certificateIdText: string;
  title: string;
  subtitle: string | null;
  secondaryLine: string | null;
  learnerName: string;
  courseTitle: string;
  issuedAt: Date;
  expiresAt: Date | null;
  signatoryName: string | null;
  signatoryDesignation: string | null;
  hasSignatureImage: boolean;
  hasLogo: boolean;
  primaryColorHex: string;
  tenantName: string;
  verificationUrl: string;
  /** Workspace time zone for the dates (OP224); India when missing. */
  timeZone?: string;
}

// ---- colours (slate scale, same as the previous server design) -----------------
const INK = '#0F172A';
const BODY = '#475569';
const SOFT = '#64748B';
const FAINT = '#94A3B8';
const RULE = '#CBD5E1';

// ---- text measuring with pdfkit's Helvetica metrics -----------------------------
let measurer: PDFKit.PDFDocument | null = null;
function measure(text: string, font: FontKey, size: number, spacing = 0): number {
  measurer ??= new PDFDocument({ autoFirstPage: false });
  return measurer.font(PDF_FONT[font]).fontSize(size).widthOfString(text, { characterSpacing: spacing });
}

/** Break `text` into lines no wider than `maxW`; at most `maxLines`, the last one ends in "…" when cut. */
export function wrapText(text: string, font: FontKey, size: number, maxW: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (measure(next, font, size) <= maxW || !cur) { cur = next; continue; }
    lines.push(cur);
    cur = word;
  }
  if (cur) lines.push(cur);
  // A single word wider than the line: cut it by characters.
  const fitted = lines.map((l) => (measure(l, font, size) <= maxW ? l : cutToWidth(l, font, size, maxW)));
  if (fitted.length <= maxLines) return fitted;
  const kept = fitted.slice(0, maxLines);
  kept[maxLines - 1] = cutToWidth(`${kept[maxLines - 1]} ${fitted.slice(maxLines).join(' ')}`, font, size, maxW);
  return kept;
}

function cutToWidth(text: string, font: FontKey, size: number, maxW: number): string {
  if (measure(text, font, size) <= maxW) return text;
  let s = text;
  while (s.length > 1 && measure(`${s}…`, font, size) > maxW) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

/** Largest size from `max` down to `min` at which `text` fits on one line (then cut if still too wide). */
function fitOneLine(text: string, font: FontKey, max: number, min: number, maxW: number): { text: string; size: number } {
  for (let size = max; size >= min; size -= 1) {
    if (measure(text, font, size) <= maxW) return { text, size };
  }
  return { text: cutToWidth(text, font, min, maxW), size: min };
}

/** "3 November 2026" in the workspace time zone (OP224); India when none is given. */
export function certDate(d: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone });
}

/** QR modules for the verify link as horizontal runs of dark squares. */
export function qrRuns(url: string): { modules: number; runs: Array<[number, number, number]> } {
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const runs: Array<[number, number, number]> = [];
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!qr.modules.get(r, c)) { c++; continue; }
      const start = c;
      while (c < n && qr.modules.get(r, c)) c++;
      runs.push([start, r, c - start]);
    }
  }
  return { modules: n, runs };
}

/** The middle block sits between these (points): below the header, above the signature. */
export const MID_TOP = 96;
export const MID_BOTTOM = 398;

/** Course title: never cut if it can be helped. 21 pt on 2 lines, else 18 or 16 pt on 3 lines; cut with an ellipsis only beyond that. */
export function courseLines(title: string): { lines: string[]; size: number } {
  for (const [size, max] of [[21, 2], [18, 3], [16, 3]] as const) {
    const all = wrapText(title, 'bold', size, 600, 99);
    if (all.length <= max) return { lines: all, size };
  }
  return { lines: wrapText(title, 'bold', 16, 600, 3), size: 16 };
}

/** Geometry of the fixed footer, exported for tests. */
export const FOOTER_TOP = 405;
export const QR_BOX = { x: PAGE_W - 92 - 86, y: 410, size: 86 };
const CONTENT_W = 640;

export function buildCertificateLayout(d: CertLayoutInput): LayoutItem[] {
  const W = PAGE_W, H = PAGE_H, cx = W / 2;
  const brand = /^#[0-9a-fA-F]{6}$/.test(d.primaryColorHex ?? '') ? d.primaryColorHex : INK;
  const items: LayoutItem[] = [];
  const left = (W - CONTENT_W) / 2;
  const center = (text: string, y: number, font: FontKey, size: number, color: string, role: string, spacing?: number): void => {
    items.push({ kind: 'text', text, x: left, y, w: CONTENT_W, align: 'center', font, size, color, role, spacing });
  };

  // Frame: thick outer + thin inner border in the workspace colour.
  items.push({ kind: 'rect', x: 24, y: 24, w: W - 48, h: H - 48, stroke: brand, lineWidth: 6 });
  items.push({ kind: 'rect', x: 36, y: 36, w: W - 72, h: H - 72, stroke: brand, lineWidth: 1 });

  // Header: logo top-left (when uploaded), workspace name centred.
  if (d.hasLogo) items.push({ kind: 'image', slot: 'logo', x: 58, y: 52, w: 120, h: 46, align: 'left' });
  const tenant = fitOneLine(d.tenantName.toUpperCase(), 'bold', 13, 9, 420);
  center(tenant.text, 66, 'bold', tenant.size, brand, 'tenant', 2);

  // Middle: built from y = 0, then shifted so the block sits centred between the
  // header and the footer. A 2-line title or a long course grows the block.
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
  const shift = MID_TOP + Math.max(0, (MID_BOTTOM - MID_TOP - y) / 2);
  for (const it of items.slice(midStart)) {
    if (it.kind === 'text') it.y += shift;
    else if (it.kind === 'line') { it.y1 += shift; it.y2 += shift; }
  }

  // Footer (fixed space). Left: date. Centre: signatory. Right: QR.
  const fy = FOOTER_TOP + 52; // signature line
  items.push({ kind: 'text', text: certDate(d.issuedAt, d.timeZone), x: 92, y: fy + 6, w: 200, align: 'left', font: 'bold', size: 12, color: INK, role: 'issued' });
  items.push({ kind: 'text', text: 'DATE OF ISSUE', x: 92, y: fy + 24, w: 200, align: 'left', font: 'bold', size: 8, color: FAINT, spacing: 1.2, role: 'issued-label' });
  if (d.expiresAt) {
    items.push({ kind: 'text', text: `Valid until ${certDate(d.expiresAt, d.timeZone)}`, x: 92, y: fy + 38, w: 220, align: 'left', font: 'regular', size: 9, color: SOFT, role: 'expires' });
  }

  if (d.signatoryName || d.hasSignatureImage) {
    if (d.hasSignatureImage) items.push({ kind: 'image', slot: 'signature', x: cx - 85, y: fy - 48, w: 170, h: 44, align: 'center' });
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
  items.push({ kind: 'qr', x: QR_BOX.x, y: QR_BOX.y, size: QR_BOX.size, modules: qr.modules, runs: qr.runs, color: INK, url: d.verificationUrl });
  items.push({ kind: 'text', text: 'SCAN TO VERIFY', x: QR_BOX.x - 20, y: QR_BOX.y + QR_BOX.size + 6, w: QR_BOX.size + 40, align: 'center', font: 'bold', size: 7, color: FAINT, spacing: 1, role: 'qr-label' });

  // Bottom centre: certificate ID and the verify link in words.
  center(`Certificate ID: ${d.certificateIdText}`, H - 74, 'regular', 9, SOFT, 'cert-id');
  center(cutToWidth(`Verify at ${d.verificationUrl}`, 'regular', 7.5, 420), H - 60, 'regular', 7.5, FAINT, 'verify-url');
  return items;
}
