// OP112 / OP113 / OP114: one certificate design drawn from certificate-layout.
import sharp from 'sharp';
import * as QRCode from 'qrcode';
import { CertificatePdfService, PREVIEW_SCALE, type CertRenderData } from './certificate-pdf.service';
import { MID_BOTTOM, PAGE_H, PAGE_W, QR_BOX, buildCertificateLayout, courseLines, type CertLayoutInput, type LayoutItem } from './certificate-layout';

const URL = 'https://acme.elevityhub.com/verify/CERT-ACME-2026-KEM8QXG6';
const base: CertRenderData = {
  certificateIdText: 'CERT-ACME-2026-KEM8QXG6', title: 'Certificate of Completion', subtitle: 'for successfully completing',
  secondaryLine: null, learnerName: 'Learner Demo', courseTitle: 'Workplace Safety Basics',
  issuedAt: new Date('2026-11-03T07:08:29Z'), expiresAt: null, signatoryName: 'Rakesh Mehta', signatoryDesignation: 'Head of L&D',
  signatureImagePath: null, logoImagePath: null, primaryColorHex: '#1D4ED8', tenantName: 'Acme Workspace', verificationUrl: URL,
};
const input = (over: Partial<CertLayoutInput> = {}): CertLayoutInput => ({ ...base, hasLogo: false, hasSignatureImage: false, ...over });
const texts = (items: LayoutItem[]) => items.filter((i): i is Extract<LayoutItem, { kind: 'text' }> => i.kind === 'text');
const byRole = (items: LayoutItem[], role: string) => texts(items).filter((t) => t.role === role);
const LONG_COURSE = 'Prevention of Sexual Harassment at the Workplace (POSH) and Code of Conduct Refresher for People Managers, 2026 Edition with Case Studies';
const svc = new CertificatePdfService({ configured: false } as never);

describe('Certificate layout (OP112 / OP113 / OP114)', () => {
  it('OP112: the preview PNG carries a real QR code of the exact verify link', async () => {
    const png = await svc.renderPreviewPng(base);
    const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
    const qr = QRCode.create(URL, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    const m = (QR_BOX.size / n) * PREVIEW_SCALE;
    let mismatches = 0;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const px = Math.round(QR_BOX.x * PREVIEW_SCALE + (c + 0.5) * m);
        const py = Math.round(QR_BOX.y * PREVIEW_SCALE + (r + 0.5) * m);
        const dark = data[py * info.width + px] < 128;
        if (dark !== !!qr.modules.get(r, c)) mismatches++;
      }
    }
    expect(mismatches).toBe(0);
    // Quiet zone: a white ring of at least 2 modules around the code.
    for (const [x, y] of [[QR_BOX.x - 2 * (QR_BOX.size / n), QR_BOX.y + 10], [QR_BOX.x + 10, QR_BOX.y - 2 * (QR_BOX.size / n)]]) {
      expect(data[Math.round(y * PREVIEW_SCALE) * info.width + Math.round(x * PREVIEW_SCALE)]).toBeGreaterThan(200);
    }
    expect(buildCertificateLayout(input()).find((i) => i.kind === 'qr')).toMatchObject({ url: URL });
  });

  it('OP114: PNG is A4 shape and the PDF is one A4-landscape page from the same layout', async () => {
    const meta = await sharp(await svc.renderPreviewPng(base)).metadata();
    expect(meta.width).toBe(Math.round(PAGE_W * PREVIEW_SCALE));
    expect(meta.height).toBe(Math.round(PAGE_H * PREVIEW_SCALE));
    const pdf = (await svc.renderPdf(base)).toString('latin1');
    expect(pdf.startsWith('%PDF')).toBe(true);
    expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(pdf).toContain(`/MediaBox [0 0 ${PAGE_W} ${PAGE_H}]`);
  });

  it('OP114: wording reads Awarded to, name, template subtitle, course; no repeated "successfully"', () => {
    const order = texts(buildCertificateLayout(input())).filter((t) => ['title', 'awarded', 'learner', 'subtitle', 'course'].includes(t.role));
    expect(order.map((t) => t.text)).toEqual(['Certificate of Completion', 'AWARDED TO', 'Learner Demo', 'for successfully completing', 'Workplace Safety Basics']);
    expect(order.map((t) => t.y)).toEqual([...order.map((t) => t.y)].sort((a, b) => a - b));
    expect(texts(buildCertificateLayout(input())).some((t) => /has successfully completed/.test(t.text))).toBe(false);
  });

  it('OP113: long name and long course fit inside the frame, nothing cut, footer and code untouched', () => {
    const items = buildCertificateLayout(input({ learnerName: 'Venkata Subrahmanya Lakshminarayana Sharma', courseTitle: LONG_COURSE, expiresAt: new Date('2027-11-03T00:00:00Z'), hasSignatureImage: true }));
    const course = byRole(items, 'course');
    expect(course.length).toBe(3);
    expect(course.map((t) => t.text).join(' ')).toBe(LONG_COURSE); // not cut
    for (const t of texts(items)) {
      expect(t.y).toBeGreaterThan(36);
      expect(t.y + t.size).toBeLessThan(PAGE_H - 36); // inside the inner border
    }
    const middle = texts(items).filter((t) => ['title', 'awarded', 'learner', 'subtitle', 'course', 'secondary'].includes(t.role));
    for (const t of middle) expect(t.y + t.size).toBeLessThanOrEqual(MID_BOTTOM);
    const sigTop = items.find((i) => i.kind === 'image' && i.slot === 'signature') as Extract<LayoutItem, { kind: 'image' }>;
    expect(Math.max(...middle.map((t) => t.y + t.size))).toBeLessThan(sigTop.y);
    const id = byRole(items, 'cert-id')[0];
    expect(id.text).toBe('Certificate ID: CERT-ACME-2026-KEM8QXG6');
    expect(id.y).toBeGreaterThan(QR_BOX.y + QR_BOX.size + 12); // below the QR and its label
  });

  it('OP113: a course title too long even for 3 lines is cut with an ellipsis, never overflowing', () => {
    const res = courseLines(`${LONG_COURSE} ${LONG_COURSE} ${LONG_COURSE}`);
    expect(res.lines.length).toBe(3);
    expect(res.size).toBe(16);
    expect(res.lines[2].endsWith('…')).toBe(true);
  });

  it('missing logo and signature: drawn without them, signatory name still shown', () => {
    const items = buildCertificateLayout(input());
    expect(items.some((i) => i.kind === 'image')).toBe(false);
    expect(byRole(items, 'signatory')[0]?.text).toBe('Rakesh Mehta');
    expect(byRole(items, 'issued')[0]?.text).toBe('3 November 2026');
  });

  it('OP224-E4 the issue date and "Valid until" follow the workspace time zone; India when none is given', () => {
    const late = { issuedAt: new Date('2026-11-02T20:00:00Z'), expiresAt: new Date('2027-11-02T20:00:00Z') };
    const all = (items: LayoutItem[]) => texts(items).map((t) => t.text);
    const india = all(buildCertificateLayout(input(late)));
    expect(india).toContain('3 November 2026');
    expect(india).toContain('Valid until 3 November 2027');
    const ny = all(buildCertificateLayout(input({ ...late, timeZone: 'America/New_York' })));
    expect(ny).toContain('2 November 2026');
    expect(ny).toContain('Valid until 2 November 2027');
  });
});
