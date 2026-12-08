import { deflateSync } from 'node:zlib';

/** Image builders for tests: no fixtures on disk, every byte is made here and says what it is. */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function header(width: number, height: number): Uint8Array {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  return chunk('IHDR', ihdr);
}

const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

export type Rgb = readonly [number, number, number];

/** A real PNG that any browser decodes. `pixel` says the colour at each pixel (default: solid red). */
export function pngBytes(
  width: number,
  height: number,
  pixel: (x: number, y: number) => Rgb = () => [200, 30, 30],
): Uint8Array {
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 3);
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x++) raw.set(pixel(x, y), row + 1 + x * 3);
  }
  return join(
    SIGNATURE,
    header(width, height),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  );
}

/** A PNG signature and header only: enough for a dimension check, not a picture. */
export function pngHeaderOnly(width: number, height: number): Uint8Array {
  return join(SIGNATURE, header(width, height));
}

/** A JPEG start and frame header only: enough for a dimension check, not a picture. */
export function jpegHeaderOnly(width: number, height: number): Uint8Array {
  const frame = new Uint8Array(19);
  const view = new DataView(frame.buffer);
  frame.set([0xff, 0xc0], 0); // SOF0
  view.setUint16(2, 17); // segment length
  frame[4] = 8; // precision
  view.setUint16(5, height);
  view.setUint16(7, width);
  frame[9] = 3; // components
  return join(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46]), frame);
}

/** Colour at a pixel of a four-quadrant picture: red, green, blue, white. Handy for pixel assertions. */
export function quadrants(width: number, height: number): (x: number, y: number) => Rgb {
  return (x, y) =>
    y < height / 2
      ? x < width / 2
        ? [255, 0, 0]
        : [0, 255, 0]
      : x < width / 2
        ? [0, 0, 255]
        : [255, 255, 255];
}
