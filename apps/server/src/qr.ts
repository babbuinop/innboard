import qrcode from 'qrcode-generator';

export interface QrCode {
  /** Modules per side, without the quiet zone. */
  size: number;
  /**
   * The dark modules as SVG path data in module units (one 1×1 square each, horizontal runs
   * merged). The client wraps it in an `<svg viewBox="-4 -4 size+8 size+8">` on a light background:
   * a QR code stays dark on light whatever the theme and needs a 4-module quiet zone to be read.
   */
  path: string;
}

export const QUIET_ZONE = 4;

/** The matrix of a code: `true` is a dark module. Any text is encoded as UTF-8. */
export function qrMatrix(text: string, level: 'L' | 'M' | 'Q' | 'H' = 'M'): boolean[][] {
  if (typeof text !== 'string' || text.length === 0)
    throw new TypeError('qr: the text must be a non-empty string');
  const code = qrcode(0, level); // type 0: the smallest version that fits
  // The library writes one byte per character: hand it the UTF-8 bytes as a binary string.
  code.addData(Buffer.from(text, 'utf8').toString('latin1'), 'Byte');
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, column) => code.isDark(row, column)),
  );
}

export function qr(text: string, level: 'L' | 'M' | 'Q' | 'H' = 'M'): QrCode {
  const matrix = qrMatrix(text, level);
  const parts: string[] = [];
  matrix.forEach((cells, row) => {
    for (let column = 0; column < cells.length;) {
      if (!cells[column]) {
        column += 1;
        continue;
      }
      let end = column;
      while (end < cells.length && cells[end]) end += 1;
      parts.push(`M${column} ${row}h${end - column}v1h-${end - column}z`);
      column = end;
    }
  });
  return { size: matrix.length, path: parts.join('') };
}
