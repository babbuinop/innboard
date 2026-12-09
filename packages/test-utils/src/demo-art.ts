import { pngBytes, type Rgb } from './images.js';

/** The demo campaign's pictures, drawn here in one flat style: rectangles and discs, no downloaded image. */

type Shape =
  | readonly ['rect', x: number, y: number, width: number, height: number, Rgb]
  | readonly ['disc', x: number, y: number, radius: number, Rgb];

const INK: Rgb = [38, 34, 48];
const STONE: Rgb = [128, 120, 112];
const FLOOR: Rgb = [196, 182, 156];
const WOOD: Rgb = [118, 84, 54];
const WATER: Rgb = [74, 122, 140];
const GOLD: Rgb = [214, 172, 84];
const PAPER: Rgb = [226, 212, 176];
const SKIN: Rgb = [222, 176, 138];
const RED: Rgb = [168, 67, 47];

function paint(width: number, height: number, background: Rgb, shapes: Shape[]): Uint8Array {
  const topFirst = [...shapes].reverse();
  return pngBytes(width, height, (x, y) => {
    for (const shape of topFirst) {
      if (shape[0] === 'rect') {
        const [, left, top, w, h, color] = shape;
        if (x >= left && x < left + w && y >= top && y < top + h) return color;
      } else {
        const [, cx, cy, radius, color] = shape;
        if ((x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) return color;
      }
    }
    return background;
  });
}

const rect = (x: number, y: number, w: number, h: number, color: Rgb): Shape => [
  'rect',
  x,
  y,
  w,
  h,
  color,
];

/** A rectangle in grid squares (70 px, the default calibration). */
const squares = (column: number, row: number, w: number, h: number, color: Rgb): Shape =>
  rect(column * 70, row * 70, w * 70, h * 70, color);

/** A walled room, in grid squares. */
const room = (column: number, row: number, w: number, h: number): Shape[] => [
  squares(column, row, w, h, STONE),
  rect(column * 70 + 10, row * 70 + 10, w * 70 - 20, h * 70 - 20, FLOOR),
];

const MAPS = {
  // 15 x 10 squares. The two small rooms are the ones its hidden areas cover.
  'entrance-hall': {
    width: 1050,
    height: 700,
    shapes: (forPlayers: boolean): Shape[] => [
      ...room(1, 1, 9, 8),
      ...room(10, 1, 4, 4),
      ...room(10, 5, 4, 4),
      rect(690, 150, 20, 70, WOOD),
      rect(690, 430, 20, 70, WOOD),
      squares(2, 2, 1, 3, WOOD),
      squares(4, 2, 1, 3, WOOD),
      ['disc', 455, 455, 90, WATER],
      ['disc', 840, 210, 50, GOLD],
      squares(11, 6, 2, 1, INK),
      squares(11, 7, 2, 1, STONE),
      // The GM's picture alone shows the trapdoor.
      ...(forPlayers ? [] : [rect(150, 500, 50, 50, INK)]),
    ],
  },
  // 10 x 10 squares.
  'reading-room': {
    width: 700,
    height: 700,
    shapes: (): Shape[] => [
      ...room(1, 1, 8, 8),
      squares(2, 3, 6, 1, WOOD),
      squares(2, 6, 6, 1, WOOD),
      ['disc', 500, 540, 80, WATER],
    ],
  },
};

export type DemoMapArt = keyof typeof MAPS;

export function demoMapPicture(art: DemoMapArt, forPlayers = false): Uint8Array {
  const { width, height, shapes } = MAPS[art];
  return paint(width, height, INK, shapes(forPlayers));
}

/** A square head-and-shoulders portrait: what differs between characters is the colours. */
export function demoPortrait(background: Rgb, clothes: Rgb, hair: Rgb): Uint8Array {
  return paint(256, 256, background, [
    ['disc', 128, 270, 100, clothes],
    ['disc', 128, 110, 64, hair],
    ['disc', 128, 126, 52, SKIN],
    ['disc', 108, 120, 6, INK],
    ['disc', 148, 120, 6, INK],
  ]);
}

/** A torn floor plan on old paper. */
export function demoPlanPicture(): Uint8Array {
  const line = (x: number, y: number, w: number, h: number) => rect(x, y, w, h, WOOD);
  return paint(640, 480, INK, [
    rect(40, 30, 560, 420, PAPER),
    ['disc', 600, 450, 90, INK], // the torn corner
    line(100, 90, 320, 8),
    line(100, 90, 8, 260),
    line(100, 342, 320, 8),
    line(412, 90, 8, 260),
    line(412, 200, 120, 8),
    line(524, 200, 8, 100),
    line(260, 90, 8, 140),
    ['disc', 470, 260, 18, RED], // where the vault is marked
  ]);
}
