import jpeg from 'jpeg-js';
import pngjs from 'pngjs';
import type { PortraitScaler } from '@innboard/application';
import { DomainError, readImage } from '@innboard/domain';

const { PNG } = pngjs;

/**
 * Pure JavaScript, so nothing native has to be packaged with the app. A portrait is a few hundred kilobytes at most
 * once scaled, but the decode holds the whole upload as pixels.
 * shortcut: a JPEG's EXIF rotation is ignored (a phone photo may come out sideways); upgrade if the GM meets one.
 */
export class JsPortraitScaler implements PortraitScaler {
  async square(bytes: Uint8Array, side: number): Promise<Uint8Array> {
    const info = readImage(bytes);
    if (!info) throw new DomainError('ASSET_INVALID', { details: [{ code: 'NOT_AN_IMAGE' }] });
    let width: number;
    let height: number;
    let data: Uint8Array;
    try {
      if (info.mimeType === 'image/png') {
        const png = PNG.sync.read(Buffer.from(bytes));
        ({ width, height, data } = png);
      } else {
        ({ width, height, data } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true }));
      }
    } catch {
      throw new DomainError('ASSET_INVALID', { details: [{ code: 'NOT_AN_IMAGE' }] });
    }

    const crop = Math.min(width, height);
    const target = Math.min(side, crop);
    const left = Math.floor((width - crop) / 2);
    const top = Math.floor((height - crop) / 2);
    const out = new PNG({ width: target, height: target });
    const ratio = crop / target;
    // Each output pixel is the average of the block of source pixels it covers, so a big photo does not alias.
    for (let y = 0; y < target; y++) {
      const y0 = top + Math.floor(y * ratio);
      const y1 = Math.max(y0 + 1, top + Math.floor((y + 1) * ratio));
      for (let x = 0; x < target; x++) {
        const x0 = left + Math.floor(x * ratio);
        const x1 = Math.max(x0 + 1, left + Math.floor((x + 1) * ratio));
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let sy = y0; sy < y1; sy++) {
          for (let sx = x0; sx < x1; sx++) {
            const i = (sy * width + sx) * 4;
            r += data[i]!;
            g += data[i + 1]!;
            b += data[i + 2]!;
            a += data[i + 3]!;
          }
        }
        const n = (y1 - y0) * (x1 - x0);
        const o = (y * target + x) * 4;
        out.data[o] = Math.round(r / n);
        out.data[o + 1] = Math.round(g / n);
        out.data[o + 2] = Math.round(b / n);
        out.data[o + 3] = Math.round(a / n);
      }
    }
    return new Uint8Array(PNG.sync.write(out));
  }
}
