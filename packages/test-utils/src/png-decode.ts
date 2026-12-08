import { inflateSync } from 'node:zlib';

export interface DecodedPng {
  width: number;
  height: number;
  /** Colour channels per pixel in `data`: 3 (RGB) or 4 (RGBA). */
  channels: 3 | 4;
  data: Uint8Array;
  /** The colour at a pixel as `[r, g, b]`; coordinates outside the picture are an error, not a guess. */
  rgb(x: number, y: number): [number, number, number];
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function paeth(left: number, above: number, upperLeft: number): number {
  const estimate = left + above - upperLeft;
  const toLeft = Math.abs(estimate - left);
  const toAbove = Math.abs(estimate - above);
  const toUpperLeft = Math.abs(estimate - upperLeft);
  if (toLeft <= toAbove && toLeft <= toUpperLeft) return left;
  return toAbove <= toUpperLeft ? above : upperLeft;
}

/**
 * Reads the pixels of a PNG, for tests that look at what a browser really drew (a screenshot). It handles what
 * browsers write: 8-bit RGB or RGBA, not interlaced, every row filter. Anything else is refused out loud.
 */
export function decodePng(bytes: Uint8Array): DecodedPng {
  if (!SIGNATURE.every((byte, i) => bytes[i] === byte)) throw new Error('Not a PNG.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let width = 0;
  let height = 0;
  let channels: 3 | 4 = 3;
  const compressed: Uint8Array[] = [];
  for (let offset = 8; offset + 8 <= bytes.length;) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
      const [depth, colour, , , interlace] = [body[8], body[9], body[10], body[11], body[12]];
      if (depth !== 8) throw new Error(`Unsupported PNG bit depth ${depth}.`);
      if (colour !== 2 && colour !== 6) throw new Error(`Unsupported PNG colour type ${colour}.`);
      if (interlace !== 0) throw new Error('Interlaced PNGs are not supported.');
      channels = colour === 2 ? 3 : 4;
    } else if (type === 'IDAT') compressed.push(body);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  if (width === 0 || height === 0) throw new Error('The PNG has no header.');

  const total = compressed.reduce((sum, part) => sum + part.length, 0);
  const joined = new Uint8Array(total);
  let at = 0;
  for (const part of compressed) {
    joined.set(part, at);
    at += part.length;
  }
  const raw = inflateSync(joined);
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error('The PNG data has the wrong length.');

  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const source = y * (stride + 1) + 1;
    const row = y * stride;
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? data[row + i - channels]! : 0;
      const above = y > 0 ? data[row - stride + i]! : 0;
      const upperLeft = y > 0 && i >= channels ? data[row - stride + i - channels]! : 0;
      const value = raw[source + i]!;
      let result: number;
      switch (filter) {
        case 0:
          result = value;
          break;
        case 1:
          result = value + left;
          break;
        case 2:
          result = value + above;
          break;
        case 3:
          result = value + ((left + above) >> 1);
          break;
        case 4:
          result = value + paeth(left, above, upperLeft);
          break;
        default:
          throw new Error(`Unknown PNG row filter ${filter}.`);
      }
      data[row + i] = result & 0xff;
    }
  }

  return {
    width,
    height,
    channels,
    data,
    rgb(x, y) {
      if (x < 0 || y < 0 || x >= width || y >= height)
        throw new Error(`Pixel ${x},${y} is outside the picture.`);
      const index = y * stride + x * channels;
      return [data[index]!, data[index + 1]!, data[index + 2]!];
    },
  };
}
