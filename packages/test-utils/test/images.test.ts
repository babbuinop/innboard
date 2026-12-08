import { describe, expect, it } from 'vitest';
import { crc32 } from 'node:zlib';
import { jpegHeaderOnly, pngBytes, pngHeaderOnly, quadrants } from '../src/images.js';

describe('image builders', () => {
  it('builds a PNG with the right signature, header and trailer', () => {
    const png = pngBytes(10, 6);
    expect(Array.from(png.subarray(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const view = new DataView(png.buffer, png.byteOffset);
    expect(view.getUint32(16)).toBe(10);
    expect(view.getUint32(20)).toBe(6);
    expect(String.fromCharCode(...png.subarray(png.length - 8, png.length - 4))).toBe('IEND');
  });

  it('writes valid chunk checksums, checked with an independent CRC (a corrupt PNG is refused by browsers)', () => {
    const png = pngBytes(4, 4);
    const view = new DataView(png.buffer, png.byteOffset);
    // IHDR is the first chunk, from byte 8: length(4) type(4) data(13) crc(4). The CRC covers type and data.
    expect(view.getUint32(8 + 4 + 4 + 13)).toBe(crc32(png.subarray(12, 12 + 4 + 13)));
    // The last chunk is IEND: length 0, so its CRC covers just the four letters.
    const end = png.length - 12;
    expect(view.getUint32(end + 8)).toBe(crc32(png.subarray(end + 4, end + 8)));
  });

  it('builds header-only PNG and JPEG for cheap dimension tests', () => {
    expect(new DataView(pngHeaderOnly(300, 200).buffer).getUint32(16)).toBe(300);
    const jpeg = jpegHeaderOnly(300, 200);
    expect(jpeg[0]).toBe(0xff);
    expect(jpeg[1]).toBe(0xd8);
  });

  it('colours the four quadrants', () => {
    const at = quadrants(10, 10);
    expect([at(1, 1), at(8, 1), at(1, 8), at(8, 8)]).toEqual([
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [255, 255, 255],
    ]);
  });
});
