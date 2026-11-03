// src/modules/certificates/certificate-pdf.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { promises as fs } from 'fs';
import { dirname, isAbsolute, join } from 'path';
import { tmpdir } from 'os';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { BunnyStorageService } from '../../common/services/bunny-storage.service';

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

  // ---- PDF (pdfkit, A4 landscape) -------------------------------------------
  async renderPdf(d: CertRenderData): Promise<Buffer> {
    // Resolve the signature bytes up front — the store may be remote, and pdfkit
    // takes a Buffer just as happily as a path.
    let sigBuf: Buffer | null = null;
    if (d.signatureImagePath) {
      sigBuf = await this.read(d.signatureImagePath);
      if (!sigBuf) {
        this.logger.error(
          `Certificate ${d.certificateIdText}: signature "${d.signatureImagePath}" is missing from ` +
            `storage — issuing WITHOUT a signature. Re-upload the signatory's PNG and re-issue.`,
        );
      }
    }
    // Branding logo is optional decoration — missing is only worth a warning.
    const logoBuf = d.logoImagePath ? await this.read(d.logoImagePath) : null;
    if (d.logoImagePath && !logoBuf) {
      this.logger.warn(`Certificate ${d.certificateIdText}: tenant logo "${d.logoImagePath}" missing — rendering without it.`);
    }
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0 });
        const chunks: Buffer[] = [];
        doc.on('data', (c: Buffer) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));

        const W = doc.page.width, H = doc.page.height;
        const color = d.primaryColorHex || '#0F172A';

        // Border frame
        doc.rect(0, 0, W, H).fill('#FFFFFF');
        doc.lineWidth(6).strokeColor(color).rect(24, 24, W - 48, H - 48).stroke();
        doc.lineWidth(1).strokeColor(color).rect(36, 36, W - 72, H - 72).stroke();

        // Tenant logo (top-left, inside the double border)
        if (logoBuf) {
          try { doc.image(logoBuf, 56, 52, { fit: [130, 52] }); } catch (e) {
            this.logger.warn(`Certificate ${d.certificateIdText}: logo could not be drawn. ${(e as Error).message}`);
          }
        }

        // Tenant name (top)
        doc.fillColor(color).font('Helvetica-Bold').fontSize(16)
          .text(d.tenantName.toUpperCase(), 0, 70, { align: 'center', width: W });

        // Title
        doc.fillColor(color).font('Helvetica-Bold').fontSize(38)
          .text(d.title, 0, 120, { align: 'center', width: W });

        // Subtitle
        if (d.subtitle) {
          doc.fillColor('#475569').font('Helvetica').fontSize(15)
            .text(d.subtitle, 0, 180, { align: 'center', width: W });
        }

        // Learner name
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(34)
          .text(d.learnerName, 0, 220, { align: 'center', width: W });
        doc.moveTo(W / 2 - 180, 268).lineTo(W / 2 + 180, 268).lineWidth(1).strokeColor('#CBD5E1').stroke();

        // Course line
        doc.fillColor('#475569').font('Helvetica').fontSize(14)
          .text('has successfully completed', 0, 284, { align: 'center', width: W });
        doc.fillColor(color).font('Helvetica-Bold').fontSize(22)
          .text(d.courseTitle, 60, 306, { align: 'center', width: W - 120 });

        if (d.secondaryLine) {
          doc.fillColor('#64748B').font('Helvetica-Oblique').fontSize(12)
            .text(d.secondaryLine, 0, 348, { align: 'center', width: W });
        }

        // Footer: issue date (left), signatory (right), verification (center-bottom)
        const footerY = H - 150;
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12)
          .text(this.fmt(d.issuedAt), 90, footerY + 22, { width: 200 });
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(9)
          .text('Date of issue', 90, footerY + 40, { width: 200 });
        if (d.expiresAt) {
          doc.fillColor('#94A3B8').font('Helvetica').fontSize(9)
            .text(`Valid until ${this.fmt(d.expiresAt)}`, 90, footerY + 54, { width: 220 });
        }

        // Signatory (right)
        const sigX = W - 300;
        if (sigBuf) {
          // A corrupt image must not fail the whole certificate, but it must be loud:
          // silently swallowing this ships a signature-less PDF nobody notices until
          // a learner downloads it.
          try {
            doc.image(sigBuf, sigX + 40, footerY - 20, { fit: [160, 44] });
          } catch (e) {
            this.logger.error(
              `Certificate ${d.certificateIdText}: signature image could not be drawn — ` +
                `rendering without it. ${(e as Error).message}`,
            );
          }
        }
        doc.moveTo(sigX, footerY + 20).lineTo(sigX + 210, footerY + 20).lineWidth(1).strokeColor('#CBD5E1').stroke();
        if (d.signatoryName) {
          doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12)
            .text(d.signatoryName, sigX, footerY + 26, { width: 210, align: 'center' });
        }
        if (d.signatoryDesignation) {
          doc.fillColor('#94A3B8').font('Helvetica').fontSize(9)
            .text(d.signatoryDesignation, sigX, footerY + 42, { width: 210, align: 'center' });
        }

        // Cert ID + verification (bottom center)
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(9)
          .text(`Certificate ID: ${d.certificateIdText}`, 0, H - 66, { align: 'center', width: W });
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(8)
          .text(`Verify at ${d.verificationUrl}`, 0, H - 52, { align: 'center', width: W });

        doc.end();
      } catch (e) { reject(e as Error); }
    });
  }

  // ---- preview PNG (SVG → sharp) --------------------------------------------
  async renderPreviewPng(d: CertRenderData): Promise<Buffer> {
    const color = d.primaryColorHex || '#0F172A';
    const esc = (s: string) => (s || '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
      <rect width="800" height="600" fill="#FFFFFF"/>
      <rect x="16" y="16" width="768" height="568" fill="none" stroke="${color}" stroke-width="5"/>
      <rect x="26" y="26" width="748" height="548" fill="none" stroke="${color}" stroke-width="1"/>
      <text x="400" y="70" text-anchor="middle" font-family="Helvetica,Arial" font-size="16" font-weight="bold" fill="${color}">${esc(d.tenantName.toUpperCase())}</text>
      <text x="400" y="150" text-anchor="middle" font-family="Helvetica,Arial" font-size="34" font-weight="bold" fill="${color}">${esc(d.title)}</text>
      <text x="400" y="195" text-anchor="middle" font-family="Helvetica,Arial" font-size="14" fill="#475569">${esc(d.subtitle || '')}</text>
      <text x="400" y="270" text-anchor="middle" font-family="Helvetica,Arial" font-size="30" font-weight="bold" fill="#0F172A">${esc(d.learnerName)}</text>
      <line x1="250" y1="290" x2="550" y2="290" stroke="#CBD5E1" stroke-width="1"/>
      <text x="400" y="320" text-anchor="middle" font-family="Helvetica,Arial" font-size="13" fill="#475569">has successfully completed</text>
      <text x="400" y="352" text-anchor="middle" font-family="Helvetica,Arial" font-size="20" font-weight="bold" fill="${color}">${esc(d.courseTitle)}</text>
      <line x1="300" y1="456" x2="500" y2="456" stroke="#CBD5E1" stroke-width="1"/>
      <text x="400" y="470" text-anchor="middle" font-family="Helvetica,Arial" font-size="12" font-weight="bold" fill="#0F172A">${esc(d.signatoryName || '')}</text>
      <text x="400" y="488" text-anchor="middle" font-family="Helvetica,Arial" font-size="10" fill="#94A3B8">${esc(d.signatoryDesignation || '')}</text>
      <text x="400" y="540" text-anchor="middle" font-family="Helvetica,Arial" font-size="10" fill="#94A3B8">Certificate ID: ${esc(d.certificateIdText)}</text>
    </svg>`;
    const base = sharp(Buffer.from(svg)).png();

    // Signature + logo are separate PNGs composited on top — the SVG can't
    // reference stored files, so they'd never appear even though the PDF draws them.
    const layers: sharp.OverlayOptions[] = [];
    const sigBuf = d.signatureImagePath ? await this.read(d.signatureImagePath) : null;
    if (sigBuf) {
      try {
        const fitted = await sharp(sigBuf)
          .resize({ width: 180, height: 46, fit: 'inside', withoutEnlargement: true })
          .png()
          .toBuffer();
        const { width = 180, height = 46 } = await sharp(fitted).metadata();
        layers.push({ input: fitted, left: Math.round(400 - width / 2), top: 452 - height });
      } catch { /* a corrupt signature must not blank the whole preview */ }
    }
    const logoBuf = d.logoImagePath ? await this.read(d.logoImagePath) : null;
    if (logoBuf) {
      try {
        const fitted = await sharp(logoBuf)
          .resize({ width: 120, height: 48, fit: 'inside', withoutEnlargement: true })
          .png()
          .toBuffer();
        // Top-left, inside the double border (mirrors the PDF).
        layers.push({ input: fitted, left: 42, top: 40 });
      } catch { /* a corrupt logo must not blank the whole preview */ }
    }
    if (!layers.length) return base.toBuffer();
    return sharp(await base.toBuffer()).composite(layers).png().toBuffer();
  }

  private fmt(d: Date): string {
    return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }
}
