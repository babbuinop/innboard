import { describe, expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import { decodePng } from '../src/png-decode.js';
import { pngBytes, quadrants } from '../src/images.js';

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  // The decoder does not check the CRC, so it is left zero here.
  return out;
}

/** Builds a PNG by hand with a chosen row filter, so every filter type is exercised against a known picture. */
function filtered(pixels: number[][][], filter: number, channels: 3 | 4): Uint8Array {
  const height = pixels.length;
  const width = pixels[0]!.length;
  const stride = width * channels;
  const rows = pixels.map((row) => Uint8Array.from(row.flatMap((p) => p.slice(0, channels))));
  const raw = new Uint8Array(height * (stride + 1));
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a),
      pb = Math.abs(p - b),
      pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = filter;
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? rows[y]![i - channels]! : 0;
      const above = y > 0 ? rows[y - 1]![i]! : 0;
      const upperLeft = y > 0 && i >= channels ? rows[y - 1]![i - channels]! : 0;
      const predicted = [0, left, above, (left + above) >> 1, paeth(left, above, upperLeft)][
        filter
      ]!;
      raw[y * (stride + 1) + 1 + i] = (rows[y]![i]! - predicted) & 0xff;
    }
  }
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = channels === 3 ? 2 : 6;
  const parts = [
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// A picture with no flat areas, so that a wrong filter cannot give the right answer by luck.
const picture = Array.from({ length: 6 }, (_, y) =>
  Array.from({ length: 7 }, (_, x) => [
    (x * 37 + y * 11) % 256,
    (x * 5 + y * 91) % 256,
    (x * y * 13) % 256,
    255 - ((x + y) % 7) * 20,
  ]),
);

describe('decoding a PNG', () => {
  it('reads what the test encoder wrote, pixel for pixel', () => {
    const decoded = decodePng(pngBytes(40, 30, quadrants(40, 30)));
    expect(decoded).toMatchObject({ width: 40, height: 30, channels: 3 });
    expect(decoded.rgb(5, 5)).toEqual([255, 0, 0]);
    expect(decoded.rgb(35, 5)).toEqual([0, 255, 0]);
    expect(decoded.rgb(5, 25)).toEqual([0, 0, 255]);
    expect(decoded.rgb(35, 25)).toEqual([255, 255, 255]);
  });

  for (const filter of [0, 1, 2, 3, 4]) {
    for (const channels of [3, 4] as const) {
      it(`undoes row filter ${filter} on ${channels === 3 ? 'RGB' : 'RGBA'}`, () => {
        const decoded = decodePng(filtered(picture, filter, channels));
        expect(decoded.channels).toBe(channels);
        for (let y = 0; y < picture.length; y++) {
          for (let x = 0; x < picture[0]!.length; x++) {
            expect(decoded.rgb(x, y), `${x},${y}`).toEqual(picture[y]![x]!.slice(0, 3));
          }
        }
        if (channels === 4) expect(decoded.data[3]).toBe(picture[0]![0]![3]);
      });
    }
  }

  it('refuses what it cannot read, out loud', () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toThrow('Not a PNG');
    const palette = filtered(picture, 0, 3);
    palette[8 + 8 + 8 + 1] = 3; // IHDR colour type -> palette
    expect(() => decodePng(palette)).toThrow('Unsupported PNG colour type 3');
  });

  it('refuses a pixel outside the picture instead of inventing one', () => {
    const decoded = decodePng(pngBytes(4, 4));
    expect(() => decoded.rgb(4, 0)).toThrow('outside');
    expect(() => decoded.rgb(0, -1)).toThrow('outside');
  });
});
