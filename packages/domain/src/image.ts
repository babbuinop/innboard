import { DomainError } from './errors.js';

/** Upload limits (DOMAIN_MODEL §15.2). */
export const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
export const MIN_IMAGE_SIDE = 64;
/** Beyond this no browser opens an image reliably. */
export const MAX_IMAGE_PIXELS = 100_000_000;
/** Beyond this Safari on iPad and iPhone may fail to decode an image: the GM console warns. */
export const LARGE_IMAGE_PIXELS = 16_000_000;

export interface ImageInfo {
  mimeType: 'image/png' | 'image/jpeg';
  extension: 'png' | 'jpg';
  width: number;
  height: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
// JPEG "start of frame" markers: the ones that carry the dimensions.
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

const startsWith = (bytes: Uint8Array, expected: number[]) =>
  expected.every((byte, index) => bytes[index] === byte);

/**
 * Detects a PNG or JPEG and reads its dimensions from the header. Only the first bytes count, never
 * the file name or the declared content type, which a client controls. `null` means "not a readable
 * PNG or JPEG".
 */
export function readImage(bytes: Uint8Array): ImageInfo | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (
      bytes.length >= 24 &&
      startsWith(bytes, PNG_SIGNATURE) &&
      String.fromCharCode(...bytes.subarray(12, 16)) === 'IHDR'
    ) {
      const width = view.getUint32(16);
      const height = view.getUint32(20);
      return width > 0 && height > 0
        ? { mimeType: 'image/png', extension: 'png', width, height }
        : null;
    }
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      let index = 2;
      while (index + 4 < bytes.length) {
        if (bytes[index] !== 0xff) return null;
        let marker = bytes[index + 1]!;
        while (marker === 0xff) {
          index += 1; // fill bytes
          marker = bytes[index + 1]!;
        }
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          index += 2; // markers without a length
          continue;
        }
        if (marker === 0xd9 || marker === 0xda) return null; // end of image or scan data before any frame header
        if (SOF.has(marker)) {
          const height = view.getUint16(index + 5);
          const width = view.getUint16(index + 7);
          return width > 0 && height > 0
            ? { mimeType: 'image/jpeg', extension: 'jpg', width, height }
            : null;
        }
        index += 2 + view.getUint16(index + 2);
      }
    }
  } catch {
    /* a truncated file */
  }
  return null;
}

export const isLargeImage = (width: number, height: number): boolean =>
  width * height > LARGE_IMAGE_PIXELS;

/** The checks every uploaded image must pass. Throws `PAYLOAD_TOO_LARGE` or `ASSET_INVALID`. */
export function checkImage(bytes: Uint8Array): ImageInfo {
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new DomainError('PAYLOAD_TOO_LARGE', {
      details: [{ code: 'TOO_LARGE', params: { maxBytes: MAX_IMAGE_BYTES } }],
    });
  }
  const info = readImage(bytes);
  if (!info) throw new DomainError('ASSET_INVALID', { details: [{ code: 'NOT_AN_IMAGE' }] });
  if (Math.min(info.width, info.height) < MIN_IMAGE_SIDE) {
    throw new DomainError('ASSET_INVALID', {
      details: [{ code: 'IMAGE_TOO_SMALL', params: { min: MIN_IMAGE_SIDE } }],
    });
  }
  if (info.width * info.height > MAX_IMAGE_PIXELS) {
    throw new DomainError('ASSET_INVALID', { details: [{ code: 'IMAGE_TOO_LARGE' }] });
  }
  return info;
}
