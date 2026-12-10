// src/modules/certificates/certificate-pdf.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { promises as fs } from 'fs';
import { dirname, isAbsolute, join } from 'path';
import { tmpdir } from 'os';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { BunnyStorageService } from '../../common/services/bunny-storage.service';
import { ASCENT, PAGE_H, PAGE_W, PDF_FONT, buildCertificateLayout, type LayoutItem } from './certificate-layout';

/** Preview PNG pixels per PDF point (2x: sharp on phone screens). */
export const PREVIEW_SCALE = 2;

export interface CertRenderData {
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
  signatureImagePath: string | null;
  /** Tenant branding logo (storage key or local path). Rendered top-left. */
  logoImagePath?: string | null;
  primaryColorHex: string;
  tenantName: string;
  verificationUrl: string;
  /** Workspace time zone for the printed dates (OP224); India when missing. */
  timeZone?: string;
}

const ROOT = join(tmpdir(), 'elevity-certs');
/** Prefix for certificate objects inside the Bunny storage zone. */
const BUNNY_PREFIX = 'certificates';

/**
 * Renders certificate PDFs (pdfkit) + preview PNGs (sharp/SVG) and persists them.
 *
 * Storage: Bunny Storage when configured (M6 spec — these artefacts must outlive
 * the process), else a local temp dir for dev. os.tmpdir() alone is NOT durable:
 * a restart wipes it while the DB keeps pointing at the dead path, which silently
 * produced signature-less certificates. Keys returned here are persisted as
 * `signature_storage_key` / `storage_path`, and `read()` accepts either a Bunny
 * key or a legacy absolute path so existing rows keep working.
 */
@Injectable()
export class CertificatePdfService {
  private readonly logger = new Logger(CertificatePdfService.name);

  constructor(private readonly storage: BunnyStorageService) {}

  // ---- storage ---------------------------------------------------------------
  private get remote(): boolean { return this.storage.configured; }

  /**
   * Legacy rows and local dev hold absolute local paths; Bunny keys are relative
   * (`certificates/...`). isAbsolute, not a leading '/': on Windows a local path
   * starts with a drive letter and was sent to Bunny by mistake.
   */
  private isLocalPath(keyOrPath: string): boolean { return isAbsolute(keyOrPath); }

  pdfPath(certId: string): string {
    return this.remote ? `${BUNNY_PREFIX}/${certId}.pdf` : join(ROOT, `${certId}.pdf`);
  }
  previewPath(certId: string): string {
    return this.remote ? `${BUNNY_PREFIX}/${certId}-preview.png` : join(ROOT, `${certId}-preview.png`);
  }
  signaturePath(signatoryId: string): string {
    return this.remote
      ? `${BUNNY_PREFIX}/signatures/${signatoryId}.png`
      : join(ROOT, 'signatures', `${signatoryId}.png`);
  }

  async saveSignature(signatoryId: string, data: Buffer): Promise<string> {
    const key = this.signaturePath(signatoryId);
    await this.write(key, data, 'image/png');
    return key;
  }

  /** Write to Bunny or local disk depending on how `key` was minted. */
  private async write(key: string, data: Buffer, contentType: string): Promise<void> {
    if (!this.isLocalPath(key)) {
      await this.storage.upload(key, data, contentType);
      return;
    }
    await fs.mkdir(dirname(key), { recursive: true }); // the file's own folder (any OS separator)
    await fs.writeFile(key, data);
  }

  async remove(keyOrPath: string): Promise<void> {
    if (!keyOrPath) return;
    if (!this.isLocalPath(keyOrPath)) { await this.storage.remove(keyOrPath); return; }
    try { await fs.unlink(keyOrPath); } catch { /* */ }
  }

  /** Read a stored object by Bunny key or legacy absolute path. Null when absent. */
  async read(keyOrPath: string): Promise<Buffer | null> {
    if (!keyOrPath) return null;
    if (this.isLocalPath(keyOrPath)) {
      try { return await fs.readFile(keyOrPath); } catch { return null; }
    }
    try {
      const res = await this.storage.fetchObject(keyOrPath);
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      this.logger.warn(`Storage read failed for "${keyOrPath}": ${(e as Error).message}`);
      return null;
    }
  }

  /** Generate + persist the PDF and preview PNG. Returns the stored PDF key/path. */
  async generateAll(d: CertRenderData): Promise<{ pdfPath: string; previewPath: string; size: number }> {
    const pdf = await this.renderPdf(d);
    const pdfPath = this.pdfPath(d.certificateIdText);
    await this.write(pdfPath, pdf, 'application/pdf');
    const png = await this.renderPreviewPng(d);
    const previewPath = this.previewPath(d.certificateIdText);
    await this.write(previewPath, png, 'image/png');
    return { pdfPath, previewPath, size: pdf.length };
  }

  // ---- shared: layout input + stored images -----------------------------------
  /** Read the signature and logo once; a missing one is drawn without (never fails the certificate). */
  private async loadImages(d: CertRenderData): Promise<{ sig: Buffer | null; logo: Buffer | null }> {
    const sig = d.signatureImagePath ? await this.read(d.signatureImagePath) : null;
    if (d.signatureImagePath && !sig) {
      this.logger.error(
        `Certificate ${d.certificateIdText}: signature image "${d.signatureImagePath}" not found in ` +
          `storage — issuing WITHOUT a signature. Re-upload the signatory's PNG and re-issue.`,
      );
    }
    const logo = d.logoImagePath ? await this.read(d.logoImagePath) : null;
    if (d.logoImagePath && !logo) {
      this.logger.warn(`Certificate ${d.certificateIdText}: tenant logo "${d.logoImagePath}" missing — rendering without it.`);
    }
    return { sig, logo };
  }

  private layout(d: CertRenderData, imgs: { sig: Buffer | null; logo: Buffer | null }): LayoutItem[] {
    return buildCertificateLayout({ ...d, hasSignatureImage: !!imgs.sig, hasLogo: !!imgs.logo });
  }

  // ---- PDF (pdfkit, A4 landscape), drawn from certificate-layout (OP114) --------
  async renderPdf(d: CertRenderData): Promise<Buffer> {
    const imgs = await this.loadImages(d);
    const items = this.layout(d, imgs);
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0 });
        const chunks: Buffer[] = [];
        doc.on('data', (c: Buffer) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.rect(0, 0, PAGE_W, PAGE_H).fill('#FFFFFF');
        for (const it of items) {
          switch (it.kind) {
            case 'rect': doc.lineWidth(it.lineWidth).strokeColor(it.stroke).rect(it.x, it.y, it.w, it.h).stroke(); break;
            case 'line': doc.moveTo(it.x1, it.y1).lineTo(it.x2, it.y2).lineWidth(it.lineWidth).strokeColor(it.color).stroke(); break;
            case 'text':
              doc.fillColor(it.color).font(PDF_FONT[it.font]).fontSize(it.size)
                .text(it.text, it.x, it.y, { width: it.w, align: it.align, lineBreak: false, characterSpacing: it.spacing ?? 0 });
              break;
            case 'image': {
              const buf = it.slot === 'logo' ? imgs.logo : imgs.sig;
              if (!buf) break;
              // A corrupt image must not fail the whole certificate, but it must be loud.
              try {
                doc.image(buf, it.x, it.y, { fit: [it.w, it.h], align: it.align === 'center' ? 'center' : undefined, valign: it.slot === 'signature' ? 'bottom' : 'center' });
              } catch (e) {
                const msg = `Certificate ${d.certificateIdText}: ${it.slot} image could not be drawn — rendering without it. ${(e as Error).message}`;
                if (it.slot === 'signature') this.logger.error(msg); else this.logger.warn(msg);
              }
              break;
            }
            case 'qr': {
              const m = it.size / it.modules;
              for (const [c, r, len] of it.runs) doc.rect(it.x + c * m, it.y + r * m, len * m + 0.02, m + 0.02);
              doc.fill(it.color);
              break;
            }
          }
        }
        doc.end();
      } catch (e) { reject(e as Error); }
    });
  }

  // ---- preview PNG (SVG -> sharp): the SAME layout, 2x for sharp phone screens --
  async renderPreviewPng(d: CertRenderData): Promise<Buffer> {
    const imgs = await this.loadImages(d);
    const items = this.layout(d, imgs);
    const S = PREVIEW_SCALE;
    const esc = (s: string) => (s || '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string));
    const family = `font-family="Helvetica, Arial, 'Liberation Sans', sans-serif"`;
    const parts: string[] = [`<rect width="${PAGE_W}" height="${PAGE_H}" fill="#FFFFFF"/>`];
    const layers: sharp.OverlayOptions[] = [];
    for (const it of items) {
      switch (it.kind) {
        case 'rect': parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="none" stroke="${it.stroke}" stroke-width="${it.lineWidth}"/>`); break;
        case 'line': parts.push(`<line x1="${it.x1}" y1="${it.y1}" x2="${it.x2}" y2="${it.y2}" stroke="${it.color}" stroke-width="${it.lineWidth}"/>`); break;
        case 'text': {
          const x = it.align === 'center' ? it.x + it.w / 2 : it.x;
          const anchor = it.align === 'center' ? 'middle' : 'start';
          const weight = it.font === 'bold' ? ' font-weight="bold"' : '';
          const style = it.font === 'oblique' ? ' font-style="italic"' : '';
          const ls = it.spacing ? ` letter-spacing="${it.spacing}"` : '';
          parts.push(`<text x="${x}" y="${(it.y + ASCENT * it.size).toFixed(2)}" text-anchor="${anchor}" ${family} font-size="${it.size}"${weight}${style}${ls} fill="${it.color}">${esc(it.text)}</text>`);
          break;
        }
        case 'qr': {
          const m = it.size / it.modules;
          const path = it.runs.map(([c, r, len]) => `M${(it.x + c * m).toFixed(3)} ${(it.y + r * m).toFixed(3)}h${(len * m).toFixed(3)}v${m.toFixed(3)}h${(-len * m).toFixed(3)}z`).join('');
          parts.push(`<path d="${path}" fill="${it.color}" shape-rendering="crispEdges"/>`);
          break;
        }
        case 'image': {
          const buf = it.slot === 'logo' ? imgs.logo : imgs.sig;
          if (!buf) break;
          try {
            const boxW = Math.round(it.w * S), boxH = Math.round(it.h * S);
            const fitted = await sharp(buf).resize({ width: boxW, height: boxH, fit: 'inside' }).png().toBuffer();
            const { width = boxW, height = boxH } = await sharp(fitted).metadata();
            const left = Math.round(it.x * S + (it.align === 'center' ? (boxW - width) / 2 : 0));
            const top = Math.round(it.y * S + (it.slot === 'signature' ? boxH - height : (boxH - height) / 2));
            layers.push({ input: fitted, left, top });
          } catch { /* a corrupt image must not blank the whole preview */ }
          break;
        }
      }
    }
    const w = Math.round(PAGE_W * S), h = Math.round(PAGE_H * S);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${PAGE_W} ${PAGE_H}">${parts.join('')}</svg>`;
    const base = await sharp(Buffer.from(svg)).png().toBuffer();
    if (!layers.length) return base;
    return sharp(base).composite(layers).png().toBuffer();
  }
}
