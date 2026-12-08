import { describe, expect, it } from 'vitest';
import { jpegHeaderOnly, pngBytes, pngHeaderOnly } from '@innboard/test-utils';
import { DomainError } from '../src/errors.js';
import {
  checkImage,
  isLargeImage,
  LARGE_IMAGE_PIXELS,
  MAX_IMAGE_BYTES,
  readImage,
} from '../src/image.js';

function refused(run: () => unknown): DomainError {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected the image to be refused');
}

describe('readImage (the bytes decide, never the name or the declared type)', () => {
  it('reads a PNG and its size from the header', () => {
    expect(readImage(pngBytes(300, 200))).toEqual({
      mimeType: 'image/png',
      extension: 'png',
      width: 300,
      height: 200,
    });
    expect(readImage(pngHeaderOnly(5000, 4000))).toMatchObject({ width: 5000, height: 4000 });
  });

  it('reads a JPEG and its size from the frame header', () => {
    expect(readImage(jpegHeaderOnly(640, 480))).toEqual({
      mimeType: 'image/jpeg',
      extension: 'jpg',
      width: 640,
      height: 480,
    });
  });

  it('refuses everything that is not a PNG or a JPEG', () => {
    const text = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const gif = new TextEncoder().encode('GIF89a\x01\x00\x01\x00');
    for (const bytes of [
      new Uint8Array(0),
      text,
      gif,
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47]),
      new Uint8Array(100),
    ]) {
      expect(readImage(bytes)).toBeNull();
    }
  });

  it('refuses a truncated file and a file with a zero side without throwing', () => {
    expect(readImage(pngBytes(300, 200).subarray(0, 20))).toBeNull();
    expect(readImage(pngHeaderOnly(0, 100))).toBeNull();
    expect(readImage(jpegHeaderOnly(100, 0))).toBeNull();
    expect(readImage(jpegHeaderOnly(100, 100).subarray(0, 6))).toBeNull();
  });

  it('works on a view into a larger buffer', () => {
    const png = pngBytes(70, 70);
    const padded = new Uint8Array(png.length + 10);
    padded.set(png, 10);
    expect(readImage(padded.subarray(10))).toMatchObject({ width: 70, height: 70 });
  });
});

describe('checkImage', () => {
  it('accepts a normal map', () => {
    expect(checkImage(pngHeaderOnly(2000, 1500))).toMatchObject({ width: 2000, height: 1500 });
  });

  it('says what is wrong, with stable codes', () => {
    expect(refused(() => checkImage(new Uint8Array(10)))).toMatchObject({
      code: 'ASSET_INVALID',
      details: [{ code: 'NOT_AN_IMAGE' }],
    });
    expect(refused(() => checkImage(pngHeaderOnly(63, 500))).details).toEqual([
      { code: 'IMAGE_TOO_SMALL', params: { min: 64 } },
    ]);
    expect(refused(() => checkImage(pngHeaderOnly(500, 63))).code).toBe('ASSET_INVALID');
    expect(checkImage(pngHeaderOnly(64, 64)).width).toBe(64);
    expect(refused(() => checkImage(pngHeaderOnly(20_000, 10_000))).details).toEqual([
      { code: 'IMAGE_TOO_LARGE' },
    ]);
  });

  it('answers PAYLOAD_TOO_LARGE for a file over the byte limit, before looking inside', () => {
    expect(refused(() => checkImage(new Uint8Array(MAX_IMAGE_BYTES + 1))).code).toBe(
      'PAYLOAD_TOO_LARGE',
    );
  });

  it('flags the images Safari on iPad and iPhone may not decode', () => {
    expect(isLargeImage(4000, 4000)).toBe(false);
    expect(isLargeImage(4001, 4000)).toBe(true);
    expect(LARGE_IMAGE_PIXELS).toBe(16_000_000);
  });
});
