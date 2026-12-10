import { pngBytes, type Rgb } from './images.js';

/**
 * The demo campaign's pictures, painted here pixel by pixel (textured stone, wood, water, paper and lamplight), so
 * no picture file is committed or downloaded. Same sizes and squares as the maps' grid (70 px, the default calibration).
 */

type Paint = Rgb | ((x: number, y: number) => Rgb);

/** One layer: inside where `depth` > 0 (pixels from its edge), faded in over `soft` pixels, then blended by `alpha`. */
interface Shape {
  box: readonly [number, number, number, number];
  depth: (x: number, y: number) => number;
  paint: Paint;
  alpha?: number;
  soft?: number;
  /** Light adds up (screen blending) instead of covering what is under it. */
  light?: boolean;
}
type Options = Pick<Shape, 'alpha' | 'soft' | 'light'>;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const screen = (a: Rgb, b: Rgb, t: number): Rgb =>
  mix(
    a,
    [
      255 - ((255 - a[0]) * (255 - b[0])) / 255,
      255 - ((255 - a[1]) * (255 - b[1])) / 255,
      255 - ((255 - a[2]) * (255 - b[2])) / 255,
    ],
    t,
  );

/** A repeatable value in [0, 1) for a lattice point. */
function hash(x: number, y: number, seed: number): number {
  let h =
    (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1), features about `scale` pixels wide. */
function noise(x: number, y: number, scale: number, seed: number): number {
  const gx = x / scale,
    gy = y / scale;
  const x0 = Math.floor(gx),
    y0 = Math.floor(gy);
  const fx = gx - x0,
    fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy);
  const top = hash(x0, y0, seed) + (hash(x0 + 1, y0, seed) - hash(x0, y0, seed)) * sx;
  const bottom =
    hash(x0, y0 + 1, seed) + (hash(x0 + 1, y0 + 1, seed) - hash(x0, y0 + 1, seed)) * sx;
  return top + (bottom - top) * sy;
}

function paint(
  width: number,
  height: number,
  background: Paint,
  shapes: Shape[],
  vignette = 0,
): Uint8Array {
  const at = (p: Paint, x: number, y: number) => (typeof p === 'function' ? p(x, y) : p);
  // Each 32 px tile lists the shapes over it, in order: a pixel looks at a handful of shapes, not all of them.
  const columns = Math.ceil(width / 32);
  const tiles: Shape[][] = Array.from({ length: columns * Math.ceil(height / 32) }, () => []);
  for (const s of shapes) {
    const [x0, y0, x1, y1] = s.box;
    for (let ty = Math.max(0, Math.floor(y0 / 32)); ty <= Math.min(height - 1, y1) / 32; ty++)
      for (let tx = Math.max(0, Math.floor(x0 / 32)); tx <= Math.min(width - 1, x1) / 32; tx++)
        tiles[ty * columns + tx]!.push(s);
  }
  return pngBytes(width, height, (x, y) => {
    let c = at(background, x, y);
    for (const s of tiles[Math.floor(y / 32) * columns + Math.floor(x / 32)]!) {
      const [x0, y0, x1, y1] = s.box;
      if (x < x0 || x >= x1 || y < y0 || y >= y1) continue;
      const d = s.depth(x, y);
      if (d <= 0) continue;
      const a = (s.alpha ?? 1) * (s.soft ? Math.min(1, d / s.soft) : 1);
      c = s.light ? screen(c, at(s.paint, x, y), a) : mix(c, at(s.paint, x, y), a);
    }
    if (vignette) {
      const dx = x / width - 0.5,
        dy = y / height - 0.5;
      c = shade(c, 1 - vignette * (dx * dx + dy * dy) * 2);
    }
    return [
      Math.round(clamp(c[0], 0, 255)),
      Math.round(clamp(c[1], 0, 255)),
      Math.round(clamp(c[2], 0, 255)),
    ];
  });
}

/* Shapes */

const rect = (x: number, y: number, w: number, h: number, p: Paint, o: Options = {}): Shape => ({
  box: [x, y, x + w, y + h],
  depth: (px, py) => Math.min(px - x + 1, x + w - px, py - y + 1, y + h - py),
  paint: p,
  ...o,
});
const ellipse = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  p: Paint,
  o: Options = {},
): Shape => ({
  box: [cx - rx, cy - ry, cx + rx + 1, cy + ry + 1],
  depth: (px, py) => (1 - Math.hypot((px - cx) / rx, (py - cy) / ry)) * Math.min(rx, ry),
  paint: p,
  ...o,
});
const disc = (cx: number, cy: number, r: number, p: Paint, o: Options = {}) =>
  ellipse(cx, cy, r, r, p, o);
/** A ring of radius `r`, `width` thick. */
const ring = (
  cx: number,
  cy: number,
  r: number,
  width: number,
  p: Paint,
  o: Options = {},
): Shape => ({
  ...disc(cx, cy, r + width, p, o),
  depth: (px, py) => width / 2 - Math.abs(Math.hypot(px - cx, py - cy) - r),
});
/** A stroke from one point to another, `width` thick, wobbling like a hand-drawn line. */
function line(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  p: Paint,
  o: Options = {},
): Shape {
  const dx = x2 - x1,
    dy = y2 - y1,
    len2 = dx * dx + dy * dy || 1;
  const pad = width + 3;
  return {
    box: [
      Math.min(x1, x2) - pad,
      Math.min(y1, y2) - pad,
      Math.max(x1, x2) + pad,
      Math.max(y1, y2) + pad,
    ],
    depth: (px, py) => {
      const t = clamp(((px - x1) * dx + (py - y1) * dy) / len2);
      const d = Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
      return width / 2 + (noise(px, py, 9, 5) - 0.5) * 1.6 - d;
    },
    paint: p,
    ...o,
  };
}
const glow = (cx: number, cy: number, r: number, color: Rgb, strength: number) =>
  disc(cx, cy, r, color, { alpha: strength, soft: r, light: true });
/** A soft shadow under something the size of `w` × `h`, cast down and to the right. */
const shadow = (x: number, y: number, w: number, h: number, offset = 6) =>
  rect(x + offset, y + offset, w, h, [0, 0, 0], { alpha: 0.5, soft: 7 });

/* Textures */

const grain =
  (base: Rgb, seed: number, amount = 0.08) =>
  (x: number, y: number) =>
    shade(
      base,
      1 + (noise(x, y, 18, seed) - 0.5) * amount * 2 + (hash(x, y, seed) - 0.5) * amount * 0.6,
    );

/** Laid stones `w` × `h`, every other row shifted half a stone, each a little different, with mortar between. */
const stones =
  (base: Rgb, w: number, h: number, seed: number) =>
  (x: number, y: number): Rgb => {
    const row = Math.floor(y / h);
    const sx = x + (row % 2) * w * 0.5;
    const col = Math.floor(sx / w);
    const lx = sx - col * w,
      ly = y - row * h;
    if (lx < 2 || ly < 2) return shade(base, 0.45);
    let k =
      0.8 +
      hash(col, row, seed) * 0.25 +
      (noise(x, y, 12, seed) - 0.5) * 0.16 +
      (hash(x, y, seed + 9) - 0.5) * 0.06;
    if (lx < 5 || ly < 5) k += 0.07;
    else if (lx > w - 4 || ly > h - 4) k -= 0.1;
    return shade(base, k);
  };

/** Boards `width` wide, running along `x` (or along `y` when `vertical`), with grain and staggered joints. */
const planks =
  (base: Rgb, seed: number, vertical: boolean, width = 12) =>
  (x: number, y: number): Rgb => {
    const across = vertical ? x : y,
      along = vertical ? y : x;
    const board = Math.floor(across / width);
    const joint = (along + hash(board, 0, seed) * 140) % 140;
    if (across - board * width < 1.2 || joint < 1.2) return shade(base, 0.5);
    return shade(
      base,
      0.82 +
        hash(board, 1, seed) * 0.22 +
        (noise(across * 4, along * 0.25, 9, seed + board) - 0.5) * 0.22,
    );
  };

/** A floor that darkens towards its walls. */
const floor =
  (x: number, y: number, w: number, h: number, texture: (x: number, y: number) => Rgb) =>
  (px: number, py: number) =>
    shade(
      texture(px, py),
      0.6 + 0.4 * clamp(Math.min(px - x, x + w - px, py - y, y + h - py) / 28),
    );

/* The palette */

const INK: Rgb = [30, 27, 36];
const ROCK: Rgb = [52, 48, 56];
const WALL: Rgb = [80, 76, 74];
const FLAG: Rgb = [84, 78, 70];
const WOOD: Rgb = [118, 84, 54];
const DARK_WOOD: Rgb = [72, 52, 34];
const WATER: Rgb = [70, 116, 132];
const DEEP: Rgb = [18, 36, 46];
const GOLD: Rgb = [226, 182, 86];
const IRON: Rgb = [70, 72, 78];
const PAPER: Rgb = [228, 214, 178];
const SKIN: Rgb = [222, 176, 138];
const RED: Rgb = [150, 46, 36];
const FLAME: Rgb = [255, 176, 84];
const BOOKS: Rgb[] = [
  [122, 47, 47],
  [47, 74, 122],
  [106, 90, 42],
  [58, 90, 58],
  [90, 58, 106],
  [138, 122, 90],
];

/* The entrance hall's furniture, in pixels */

/** A walled room, in grid squares: a band of wall blocks around a flagstone floor. */
function room(col: number, row: number, w: number, h: number, seed: number): Shape[] {
  const [x, y, W, H] = [col * 70, row * 70, w * 70, h * 70];
  return [
    rect(x, y, W, H, stones(WALL, 28, 14, seed)),
    rect(
      x + 12,
      y + 12,
      W - 24,
      H - 24,
      floor(x + 12, y + 12, W - 24, H - 24, stones(FLAG, 35, 35, seed)),
    ),
  ];
}

/** A bookcase seen from above: a dark frame and a row of spines, a few missing. */
function bookcase(x: number, y: number, w: number, h: number, seed: number): Shape[] {
  const vertical = h > w;
  return [
    shadow(x, y, w, h),
    rect(x, y, w, h, grain(DARK_WOOD, seed)),
    rect(x + 6, y + 6, w - 12, h - 12, (px, py) => {
      const along = vertical ? py : px;
      const band = Math.floor(along / 9);
      if (hash(band, 4, seed) < 0.12) return shade(DARK_WOOD, 0.45);
      const book = BOOKS[Math.floor(hash(band, 3, seed) * BOOKS.length)]!;
      const across = vertical ? (px - x) / w : (py - y) / h;
      return shade(book, along % 9 < 1.5 ? 0.5 : 0.75 + 0.35 * Math.sin(across * Math.PI));
    }),
  ];
}

/** Books and stones fallen around a spot. */
function scatter(cx: number, cy: number, spread: number, count: number, seed: number): Shape[] {
  const out: Shape[] = [];
  for (let i = 0; i < count; i++) {
    const a = hash(i, 1, seed) * Math.PI * 2,
      r = spread * (0.4 + hash(i, 2, seed) * 0.6);
    const x = cx + Math.cos(a) * r,
      y = cy + Math.sin(a) * r;
    if (hash(i, 3, seed) < 0.4) {
      out.push(shadow(x, y, 14, 10, 3), rect(x, y, 14, 10, shade(BOOKS[i % BOOKS.length]!, 0.85)));
    } else {
      const size = 3 + hash(i, 4, seed) * 6;
      out.push(
        disc(x + 2, y + 2, size, [0, 0, 0], { alpha: 0.4, soft: 3 }),
        disc(x, y, size, grain(shade(WALL, 0.8 + hash(i, 5, seed) * 0.3), i), { soft: 1.5 }),
      );
    }
  }
  return out;
}

function door(x: number, y: number, w: number, h: number, seed: number): Shape[] {
  return [
    rect(x, y, w, h, shade(INK, 0.8)),
    rect(x + 2, y + 2, w - 4, h - 4, planks(WOOD, seed, w < h, 8)),
    rect(x + 2, y + h * 0.25, w - 4, 4, IRON),
    rect(x + 2, y + h * 0.7, w - 4, 4, IRON),
  ];
}

function pillar(cx: number, cy: number, seed: number): Shape[] {
  return [
    disc(cx + 7, cy + 7, 28, [0, 0, 0], { alpha: 0.5, soft: 9 }),
    disc(cx, cy, 27, shade(WALL, 0.7)),
    disc(cx, cy, 22, (x, y) =>
      shade(grain(WALL, seed)(x, y), 1.1 - ((x - cx + y - cy) / 44) * 0.35),
    ),
  ];
}

function torch(x: number, y: number): Shape[] {
  return [
    glow(x, y, 200, FLAME, 0.2),
    disc(x, y, 8, shade(IRON, 0.6)),
    disc(x, y, 4.5, FLAME, { soft: 2 }),
  ];
}

function chest(cx: number, cy: number): Shape[] {
  const [x, y, w, h] = [cx - 42, cy - 28, 84, 56];
  const coins: Shape[] = [];
  for (let i = 0; i < 22; i++) {
    const a = hash(i, 7, 3) * Math.PI * 2,
      r = 44 + hash(i, 8, 3) * 30;
    coins.push(
      disc(
        cx + Math.cos(a) * r,
        cy + Math.sin(a) * r * 0.8,
        4.5,
        shade(GOLD, 0.8 + hash(i, 9, 3) * 0.35),
        {
          soft: 1.5,
        },
      ),
    );
  }
  return [
    glow(cx, cy, 120, GOLD, 0.22),
    shadow(x, y, w, h, 7),
    rect(x, y, w, h, planks(WOOD, 11, false, 9)),
    rect(x, y, w, 5, GOLD),
    rect(x, y + h - 5, w, 5, GOLD),
    rect(x + 16, y, 6, h, GOLD),
    rect(x + w - 22, y, 6, h, GOLD),
    disc(cx, cy, 7, shade(GOLD, 0.7)),
    ...coins,
  ];
}

/** A stair going down: each step a shade darker, with a pale lip. */
function stairDown(x: number, y: number, w: number, h: number): Shape[] {
  return [
    rect(x - 6, y, w + 12, h, shade(INK, 0.9)),
    rect(x, y, w, h, (px, py) => {
      const step = Math.floor((py - y) / 14);
      const lip = (py - y) % 14 < 2.5;
      return shade(grain(FLAG, 21)(px, py), lip ? 1.15 - step * 0.08 : 0.92 - step * 0.085);
    }),
  ];
}

function trapdoor(x: number, y: number, w: number, h: number): Shape[] {
  return [
    rect(x - 3, y - 3, w + 6, h + 6, shade(INK, 0.7)),
    rect(x, y, w, h, planks(shade(WOOD, 0.85), 31, true, 10)),
    ring(x + w / 2, y + h / 2, 7, 3, IRON),
  ];
}

/** The pool where the floor gave way: deep in the middle, rippled, catching the light here and there. */
const pool = (cx: number, cy: number, r: number) => (x: number, y: number) => {
  const d = Math.hypot(x - cx, y - cy) / r;
  const n = noise(x, y, 10, 12);
  return shade(
    mix(DEEP, WATER, clamp(d * 1.1)),
    1 + Math.sin(d * 14 + n * 9) * 0.035 + (n > 0.72 ? 0.12 : 0),
  );
};

const MAPS = {
  // 15 x 10 squares. The two small rooms are the ones its hidden areas cover.
  'entrance-hall': {
    width: 1050,
    height: 700,
    shapes: (forPlayers: boolean): Shape[] => [
      ...room(1, 1, 9, 8, 1),
      ...room(10, 1, 4, 4, 2),
      ...room(10, 5, 4, 4, 3),
      ...door(686, 150, 28, 70, 4),
      ...door(686, 430, 28, 70, 5),
      ...bookcase(140, 140, 70, 210, 6),
      ...bookcase(280, 140, 70, 210, 7),
      ...bookcase(560, 84, 112, 34, 8),
      ...scatter(250, 380, 70, 14, 9),
      ...scatter(455, 455, 112, 22, 10),
      disc(455, 455, 104, shade(INK, 0.8), { soft: 8 }),
      disc(455, 455, 92, pool(455, 455, 92), { soft: 5 }),
      ...pillar(595, 210, 13),
      ...pillar(595, 525, 14),
      ...chest(840, 210),
      ...stairDown(770, 420, 140, 140),
      ...scatter(880, 520, 40, 12, 15),
      // The GM's picture alone shows the trapdoor.
      ...(forPlayers ? [] : trapdoor(150, 500, 50, 50)),
      ...torch(385, 84),
      ...torch(84, 420),
      ...torch(840, 84),
      ...torch(966, 470),
    ],
  },
};

export type DemoMapArt = keyof typeof MAPS;

// The pictures never change and the tests build the demo many times: each is painted once per process.
const painted = new Map<string, Uint8Array>();
const once = (key: string, make: () => Uint8Array) => {
  if (!painted.has(key)) painted.set(key, make());
  return painted.get(key)!;
};

export function demoMapPicture(art: DemoMapArt, forPlayers = false): Uint8Array {
  return once(`${art}/${forPlayers}`, () => {
    const { width, height, shapes } = MAPS[art];
    return paint(width, height, stones(ROCK, 40, 20, 99), shapes(forPlayers), 0.9);
  });
}

/** A square head-and-shoulders portrait, lit from the upper left: what differs between characters is the colours. */
export function demoPortrait(background: Rgb, clothes: Rgb, hair: Rgb): Uint8Array {
  return once(`portrait/${background}/${clothes}/${hair}`, () => {
    const lit = (base: Rgb, cx: number, cy: number, r: number) => (x: number, y: number) =>
      shade(base, 1.08 - clamp((x - cx + (y - cy) * 0.6) / r, -1, 1) * 0.22);
    const strands = (x: number, y: number) =>
      shade(lit(hair, 128, 100, 90)(x, y), 0.85 + noise(x * 3, y * 0.4, 6, 2) * 0.3);
    return paint(
      256,
      256,
      (x, y) => shade(grain(background, 1, 0.05)(x, y), 1.15 - Math.hypot(x - 110, y - 90) / 300),
      [
        ellipse(128, 118, 72, 84, strands),
        ellipse(128, 286, 122, 84, (x, y) =>
          shade(lit(clothes, 128, 260, 130)(x, y), 0.9 + noise(x, y, 14, 4) * 0.15),
        ),
        ellipse(128, 206, 32, 15, shade(clothes, 0.6)),
        rect(112, 160, 32, 44, lit(shade(SKIN, 0.85), 128, 180, 30)),
        ellipse(128, 184, 22, 9, shade(SKIN, 0.55), { alpha: 0.5, soft: 6 }),
        ellipse(80, 128, 9, 14, shade(SKIN, 0.85)),
        ellipse(176, 128, 9, 14, shade(SKIN, 0.75)),
        ellipse(128, 124, 48, 58, lit(SKIN, 128, 118, 60)),
        ellipse(128, 76, 54, 30, strands),
        ellipse(110, 124, 8, 4.5, [236, 230, 220]),
        ellipse(146, 124, 8, 4.5, [236, 230, 220]),
        disc(111, 124, 3.6, INK),
        disc(147, 124, 3.6, INK),
        ellipse(110, 112, 10, 2.5, shade(hair, 0.7)),
        ellipse(146, 112, 10, 2.5, shade(hair, 0.7)),
        ellipse(132, 142, 5, 11, shade(SKIN, 0.7), { alpha: 0.35, soft: 4 }),
        ellipse(128, 160, 12, 3, [158, 92, 86], { soft: 1.5 }),
      ],
      0.9,
    );
  });
}

/** A torn floor plan on old paper, lying on a table: walls in ink, the vault ringed in red. */
export function demoPlanPicture(): Uint8Array {
  return once('plan', () => {
    const pen = shade(INK, 1.4);
    const ink = (x1: number, y1: number, x2: number, y2: number, width = 5, alpha = 0.85) =>
      line(x1, y1, x2, y2, width, pen, { alpha });
    const paper: Shape = {
      box: [30, 20, 612, 462],
      depth: (x, y) => {
        const edges = Math.min(x - 40, 600 - x, y - 30, 450 - y) + (noise(x, y, 7, 3) - 0.5) * 10;
        // The torn corner: a rough-edged bite out of the bottom right.
        const torn = Math.hypot(x - 600, y - 450) - 90 + (noise(x, y, 5, 4) - 0.5) * 16;
        return Math.min(edges, torn);
      },
      paint: (x, y) => {
        const base = mix(PAPER, [176, 146, 98], clamp((noise(x, y, 60, 6) - 0.55) * 2.2));
        const fold = Math.abs(x - 320) < 2 || Math.abs(y - 240) < 2 ? 0.88 : 1;
        return shade(grain(base, 7, 0.05)(x, y), fold);
      },
      soft: 3,
    };
    return paint(
      640,
      480,
      planks(DARK_WOOD, 41, false, 40),
      [
        {
          box: [36, 26, 620, 470],
          depth: (x, y) => paper.depth(x - 6, y - 6) + 4,
          paint: [0, 0, 0],
          alpha: 0.55,
          soft: 12,
        },
        paper,
        ink(100, 90, 420, 90),
        ink(100, 90, 100, 350),
        ink(100, 350, 420, 350),
        ink(420, 90, 420, 350),
        ink(420, 200, 530, 200),
        ink(530, 200, 530, 300),
        ink(420, 300, 530, 300),
        ink(260, 90, 260, 230),
        ink(170, 150, 170, 290, 3, 0.5),
        ink(200, 150, 200, 290, 3, 0.5),
        // A compass mark in the corner.
        ink(540, 60, 540, 130, 3, 0.7),
        ink(505, 95, 575, 95, 3, 0.7),
        disc(540, 60, 5, pen, { alpha: 0.7 }),
        // Where the vault is marked: a red ring and a cross.
        ring(470, 255, 20, 4, RED, { alpha: 0.85 }),
        line(458, 243, 482, 267, 4, RED, { alpha: 0.85 }),
        line(482, 243, 458, 267, 4, RED, { alpha: 0.85 }),
      ],
      0.6,
    );
  });
}
