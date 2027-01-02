"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var CertificatePdfService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CertificatePdfService = exports.PREVIEW_SCALE = void 0;
const common_1 = require("@nestjs/common");
const fs_1 = require("fs");
const path_1 = require("path");
const os_1 = require("os");
const pdfkit_1 = __importDefault(require("pdfkit"));
const sharp_1 = __importDefault(require("sharp"));
const bunny_storage_service_1 = require("../../common/services/bunny-storage.service");
const certificate_layout_1 = require("./certificate-layout");
exports.PREVIEW_SCALE = 2;
const ROOT = (0, path_1.join)((0, os_1.tmpdir)(), 'elevity-certs');
const BUNNY_PREFIX = 'certificates';
let CertificatePdfService = CertificatePdfService_1 = class CertificatePdfService {
    storage;
    logger = new common_1.Logger(CertificatePdfService_1.name);
    constructor(storage) {
        this.storage = storage;
    }
    get remote() { return this.storage.configured; }
    isLocalPath(keyOrPath) { return (0, path_1.isAbsolute)(keyOrPath); }
    pdfPath(certId) {
        return this.remote ? `${BUNNY_PREFIX}/${certId}.pdf` : (0, path_1.join)(ROOT, `${certId}.pdf`);
    }
    previewPath(certId) {
        return this.remote ? `${BUNNY_PREFIX}/${certId}-preview.png` : (0, path_1.join)(ROOT, `${certId}-preview.png`);
    }
    signaturePath(signatoryId) {
        return this.remote
            ? `${BUNNY_PREFIX}/signatures/${signatoryId}.png`
            : (0, path_1.join)(ROOT, 'signatures', `${signatoryId}.png`);
    }
    async saveSignature(signatoryId, data) {
        const key = this.signaturePath(signatoryId);
        await this.write(key, data, 'image/png');
        return key;
    }
    async write(key, data, contentType) {
        if (!this.isLocalPath(key)) {
            await this.storage.upload(key, data, contentType);
            return;
        }
        await fs_1.promises.mkdir((0, path_1.dirname)(key), { recursive: true });
        await fs_1.promises.writeFile(key, data);
    }
    async remove(keyOrPath) {
        if (!keyOrPath)
            return;
        if (!this.isLocalPath(keyOrPath)) {
            await this.storage.remove(keyOrPath);
            return;
        }
        try {
            await fs_1.promises.unlink(keyOrPath);
        }
        catch { }
    }
    async read(keyOrPath) {
        if (!keyOrPath)
            return null;
        if (this.isLocalPath(keyOrPath)) {
            try {
                return await fs_1.promises.readFile(keyOrPath);
            }
            catch {
                return null;
            }
        }
        try {
            const res = await this.storage.fetchObject(keyOrPath);
            if (!res.ok)
                return null;
            return Buffer.from(await res.arrayBuffer());
        }
        catch (e) {
            this.logger.warn(`Storage read failed for "${keyOrPath}": ${e.message}`);
            return null;
        }
    }
    async generateAll(d) {
        const pdf = await this.renderPdf(d);
        const pdfPath = this.pdfPath(d.certificateIdText);
        await this.write(pdfPath, pdf, 'application/pdf');
        const png = await this.renderPreviewPng(d);
        const previewPath = this.previewPath(d.certificateIdText);
        await this.write(previewPath, png, 'image/png');
        return { pdfPath, previewPath, size: pdf.length };
    }
    async loadImages(d) {
        const sig = d.signatureImagePath ? await this.read(d.signatureImagePath) : null;
        if (d.signatureImagePath && !sig) {
            this.logger.error(`Certificate ${d.certificateIdText}: signature image "${d.signatureImagePath}" not found in ` +
                `storage — issuing WITHOUT a signature. Re-upload the signatory's PNG and re-issue.`);
        }
        const logo = d.logoImagePath ? await this.read(d.logoImagePath) : null;
        if (d.logoImagePath && !logo) {
            this.logger.warn(`Certificate ${d.certificateIdText}: tenant logo "${d.logoImagePath}" missing — rendering without it.`);
        }
        return { sig, logo };
    }
    layout(d, imgs) {
        return (0, certificate_layout_1.buildCertificateLayout)({ ...d, hasSignatureImage: !!imgs.sig, hasLogo: !!imgs.logo });
    }
    async renderPdf(d) {
        const imgs = await this.loadImages(d);
        const items = this.layout(d, imgs);
        return new Promise((resolve, reject) => {
            try {
                const doc = new pdfkit_1.default({ size: 'A4', layout: 'landscape', margin: 0 });
                const chunks = [];
                doc.on('data', (c) => chunks.push(c));
                doc.on('end', () => resolve(Buffer.concat(chunks)));
                doc.rect(0, 0, certificate_layout_1.PAGE_W, certificate_layout_1.PAGE_H).fill('#FFFFFF');
                for (const it of items) {
                    switch (it.kind) {
                        case 'rect':
                            doc.lineWidth(it.lineWidth).strokeColor(it.stroke).rect(it.x, it.y, it.w, it.h).stroke();
                            break;
                        case 'line':
                            doc.moveTo(it.x1, it.y1).lineTo(it.x2, it.y2).lineWidth(it.lineWidth).strokeColor(it.color).stroke();
                            break;
                        case 'text':
                            doc.fillColor(it.color).font(certificate_layout_1.PDF_FONT[it.font]).fontSize(it.size)
                                .text(it.text, it.x, it.y, { width: it.w, align: it.align, lineBreak: false, characterSpacing: it.spacing ?? 0 });
                            break;
                        case 'image': {
                            const buf = it.slot === 'logo' ? imgs.logo : imgs.sig;
                            if (!buf)
                                break;
                            try {
                                doc.image(buf, it.x, it.y, { fit: [it.w, it.h], align: it.align === 'center' ? 'center' : undefined, valign: it.slot === 'signature' ? 'bottom' : 'center' });
                            }
                            catch (e) {
                                const msg = `Certificate ${d.certificateIdText}: ${it.slot} image could not be drawn — rendering without it. ${e.message}`;
                                if (it.slot === 'signature')
                                    this.logger.error(msg);
                                else
                                    this.logger.warn(msg);
                            }
                            break;
                        }
                        case 'qr': {
                            const m = it.size / it.modules;
                            for (const [c, r, len] of it.runs)
                                doc.rect(it.x + c * m, it.y + r * m, len * m + 0.02, m + 0.02);
                            doc.fill(it.color);
                            break;
                        }
                    }
                }
                doc.end();
            }
            catch (e) {
                reject(e);
            }
        });
    }
    async renderPreviewPng(d) {
        const imgs = await this.loadImages(d);
        const items = this.layout(d, imgs);
        const S = exports.PREVIEW_SCALE;
        const esc = (s) => (s || '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
        const family = `font-family="Helvetica, Arial, 'Liberation Sans', sans-serif"`;
        const parts = [`<rect width="${certificate_layout_1.PAGE_W}" height="${certificate_layout_1.PAGE_H}" fill="#FFFFFF"/>`];
        const layers = [];
        for (const it of items) {
            switch (it.kind) {
                case 'rect':
                    parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="none" stroke="${it.stroke}" stroke-width="${it.lineWidth}"/>`);
                    break;
                case 'line':
                    parts.push(`<line x1="${it.x1}" y1="${it.y1}" x2="${it.x2}" y2="${it.y2}" stroke="${it.color}" stroke-width="${it.lineWidth}"/>`);
                    break;
                case 'text': {
                    const x = it.align === 'center' ? it.x + it.w / 2 : it.x;
                    const anchor = it.align === 'center' ? 'middle' : 'start';
                    const weight = it.font === 'bold' ? ' font-weight="bold"' : '';
                    const style = it.font === 'oblique' ? ' font-style="italic"' : '';
                    const ls = it.spacing ? ` letter-spacing="${it.spacing}"` : '';
                    parts.push(`<text x="${x}" y="${(it.y + certificate_layout_1.ASCENT * it.size).toFixed(2)}" text-anchor="${anchor}" ${family} font-size="${it.size}"${weight}${style}${ls} fill="${it.color}">${esc(it.text)}</text>`);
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
                    if (!buf)
                        break;
                    try {
                        const boxW = Math.round(it.w * S), boxH = Math.round(it.h * S);
                        const fitted = await (0, sharp_1.default)(buf).resize({ width: boxW, height: boxH, fit: 'inside' }).png().toBuffer();
                        const { width = boxW, height = boxH } = await (0, sharp_1.default)(fitted).metadata();
                        const left = Math.round(it.x * S + (it.align === 'center' ? (boxW - width) / 2 : 0));
                        const top = Math.round(it.y * S + (it.slot === 'signature' ? boxH - height : (boxH - height) / 2));
                        layers.push({ input: fitted, left, top });
                    }
                    catch { }
                    break;
                }
            }
        }
        const w = Math.round(certificate_layout_1.PAGE_W * S), h = Math.round(certificate_layout_1.PAGE_H * S);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${certificate_layout_1.PAGE_W} ${certificate_layout_1.PAGE_H}">${parts.join('')}</svg>`;
        const base = await (0, sharp_1.default)(Buffer.from(svg)).png().toBuffer();
        if (!layers.length)
            return base;
        return (0, sharp_1.default)(base).composite(layers).png().toBuffer();
    }
};
exports.CertificatePdfService = CertificatePdfService;
exports.CertificatePdfService = CertificatePdfService = CertificatePdfService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [bunny_storage_service_1.BunnyStorageService])
], CertificatePdfService);
//# sourceMappingURL=certificate-pdf.service.js.map