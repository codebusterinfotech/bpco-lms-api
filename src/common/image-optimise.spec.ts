import { crc32 } from 'zlib';
import sharp from 'sharp';
import { optimiseImage } from './image-optimise';

/** A few-byte PNG whose header claims the given size (no pixel data is ever decoded). */
function pngClaiming(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', Buffer.alloc(0)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('optimiseImage pixel limit (SEC73)', () => {
  it('refuses a small file that claims more than 100 megapixels, before decoding it', async () => {
    await expect(optimiseImage(pngClaiming(20_000, 20_000), 'gallery')).rejects.toMatchObject({
      response: { error: { code: 'image_too_large' } },
    });
  });

  it('a normal picture still becomes a WebP', async () => {
    const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#336699' } }).png().toBuffer();
    const out = await optimiseImage(png, 'gallery');
    expect((await sharp(out).metadata()).format).toBe('webp');
  });
});
