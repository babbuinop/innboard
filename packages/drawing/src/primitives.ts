// SVG drawing primitives and furniture, ported from the single-file browser map tool this platform grew out of.
// Differences from that original, all mechanical:
//  - nodes come from server/svg.js, not from the DOM;
//  - no "print" mode: the platform has no printing, the normal branch stays;
//  - the render state (reveals and options of the level being drawn, plus the translator) lives in `ctx`, set by
//    render.js at the start of every render. Rendering is synchronous, so levels never interfere with each other.
// Seeds and drawing order are identical to the original: that is what guarantees pixel parity.
import { SvgNode } from './svg.js';

export type SvgNodeLike = SvgNode;
export type Attrs = Record<string, string | number | null | undefined>;
/** A floor rectangle: column, row, width, height (in squares). */
export type Floor = [number, number, number, number];
export interface RingOptions {
  stairNW?: 'both' | 'up' | 'down';
  stairSE?: 'both' | 'up' | 'down';
  windows?: Array<[string, number]>;
  lamps?: Array<[number, number]>;
  drains?: Array<[number, number]>;
  extra?: (g: SvgNode) => void;
}
interface RenderContext {
  layers: Record<string, boolean>;
  options: { grid?: boolean; coords?: boolean; lights?: boolean };
  t: (key: string) => string;
}

export const S = 40; // one square = 5 ft = 1.5 m
export const WALL = 16; // wall thickness in drawing units
export const FW = 40,
  FH = 20; // footprint of every level: 60 m × 30 m

export const ctx: RenderContext = { layers: {}, options: {}, t: (key: string) => key };

/* ===================== PRIMITIVES ===================== */

export function el(tag: string, attrs: Attrs, parent: SvgNode | undefined) {
  const n = new SvgNode(tag);
  for (const k in attrs)
    if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}
export function R(p: SvgNode, c: number, r: number, w: number, h: number, a?: Attrs) {
  return el('rect', Object.assign({ x: c * S, y: r * S, width: w * S, height: h * S }, a || {}), p);
}
export function Ci(p: SvgNode, c: number, r: number, rad: number, a?: Attrs) {
  return el('circle', Object.assign({ cx: c * S, cy: r * S, r: rad * S }, a || {}), p);
}
export function Ln(p: SvgNode, x1: number, y1: number, x2: number, y2: number, a?: Attrs) {
  return el('line', Object.assign({ x1: x1 * S, y1: y1 * S, x2: x2 * S, y2: y2 * S }, a || {}), p);
}
export function Gr(p: SvgNode, a?: Attrs) {
  return el('g', a || {}, p);
}
export function Tx(p: SvgNode, c: number, r: number, str: string, cl: string) {
  const t = el('text', { x: c * S, y: r * S, class: cl || 'label' }, p);
  t.textContent = str;
  return t;
}
export function rot(deg: number, c: number, r: number) {
  return 'rotate(' + deg + ' ' + c * S + ' ' + r * S + ')';
}
export function tr(c: number, r: number) {
  return 'translate(' + c * S + ' ' + r * S + ')';
}
export function rng(seed: number) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shadowed(p: SvgNode, a?: Attrs) {
  return Gr(p, Object.assign({ filter: 'url(#shadow)' }, a || {}));
}
const WOOD = '#6c5034';
const WOOD_LINE = '#2d2013';

/* A revealable layer: players see it only when switched on; the DM always sees it, translucent when off. */
export function layer(
  g: SvgNode,
  id: string,
  drawFn: (g: SvgNode, on: boolean) => void,
  mode: 'dm' | 'player',
) {
  const on = !!ctx.layers[id];
  if (on) {
    drawFn(Gr(g), true);
    return;
  }
  if (mode === 'dm') drawFn(Gr(g, { opacity: 0.32, class: 'ghost' }), false);
}

/* ===================== FURNITURE ===================== */

export function wood(
  p: SvgNode,
  c: number,
  r: number,
  w: number,
  h: number,
  o: { transform?: string; fill?: string } | undefined,
) {
  o = o || {};
  const g = shadowed(p, o.transform ? { transform: o.transform } : {});
  R(g, c, r, w, h, { rx: 3, fill: o.fill || WOOD, stroke: WOOD_LINE, 'stroke-width': 2 });
  const long = w >= h;
  const n = Math.max(2, Math.round((long ? h : w) / 0.34));
  for (let i = 1; i < n; i++) {
    if (long)
      Ln(g, c + 0.05, r + (h * i) / n, c + w - 0.05, r + (h * i) / n, {
        stroke: 'rgba(0,0,0,.32)',
        'stroke-width': 1.2,
      });
    else
      Ln(g, c + (w * i) / n, r + 0.05, c + (w * i) / n, r + h - 0.05, {
        stroke: 'rgba(0,0,0,.32)',
        'stroke-width': 1.2,
      });
  }
  R(g, c + 0.02, r + 0.02, w - 0.04, h * 0.18, { rx: 2, fill: 'rgba(255,255,255,.07)' });
  return g;
}
export function crate(p: SvgNode, c: number, r: number) {
  const g = wood(p, c, r, 1, 1, { fill: '#7a5d3c' });
  Ln(g, c + 0.08, r + 0.08, c + 0.92, r + 0.92, { stroke: 'rgba(0,0,0,.4)', 'stroke-width': 1.6 });
  Ln(g, c + 0.92, r + 0.08, c + 0.08, r + 0.92, { stroke: 'rgba(0,0,0,.4)', 'stroke-width': 1.6 });
  R(g, c + 0.1, r + 0.1, 0.8, 0.8, {
    fill: 'none',
    stroke: 'rgba(0,0,0,.35)',
    'stroke-width': 1.4,
  });
}
export function pillar(p: SvgNode, c: number, r: number) {
  const g = shadowed(p);
  R(g, c, r, 1, 1, { rx: 3, fill: '#6f747f', stroke: '#1b1d22', 'stroke-width': 2.5 });
  R(g, c + 0.14, r + 0.14, 0.72, 0.72, {
    rx: 2,
    fill: '#8a909b',
    stroke: 'rgba(0,0,0,.35)',
    'stroke-width': 1.2,
  });
  R(g, c + 0.14, r + 0.14, 0.72, 0.18, { rx: 2, fill: 'rgba(255,255,255,.12)' });
}
export function barrel(p: SvgNode, c: number, r: number, rad: number) {
  const g = shadowed(p);
  Ci(g, c, r, rad, { fill: '#7a5a38', stroke: '#2b2217', 'stroke-width': 2 });
  Ci(g, c, r, rad * 0.78, { fill: 'none', stroke: 'rgba(0,0,0,.45)', 'stroke-width': 2 });
  Ci(g, c, r, rad * 0.5, {
    fill: 'rgba(0,0,0,.18)',
    stroke: 'rgba(0,0,0,.35)',
    'stroke-width': 1.2,
  });
  Ln(g, c - rad * 0.5, r, c + rad * 0.5, r, { stroke: 'rgba(0,0,0,.3)', 'stroke-width': 1.2 });
}
export function drain(p: SvgNode, c: number, r: number) {
  Ci(p, c, r, 0.3, { fill: '#17191d', stroke: '#585d66', 'stroke-width': 2 });
  [-0.14, 0, 0.14].forEach((d) =>
    Ln(p, c + d, r - 0.22, c + d, r + 0.22, { stroke: '#585d66', 'stroke-width': 1.5 }),
  );
}
export function basin(p: SvgNode, c: number, r: number) {
  const g = shadowed(p);
  Ci(g, c, r, 0.46, { fill: '#6a6f78', stroke: '#22252b', 'stroke-width': 2 });
  Ci(g, c, r, 0.34, { fill: '#3d6b7a' });
  Ci(g, c - 0.1, r - 0.1, 0.1, { fill: 'rgba(255,255,255,.28)' });
}
export function sconce(p: SvgNode, c: number, r: number) {
  Ci(p, c, r, 0.13, { fill: '#2a2c31', stroke: '#111', 'stroke-width': 1.5 });
  Ci(p, c, r, 0.07, { fill: '#ffb84a' });
}
export function candle(p: SvgNode, c: number, r: number) {
  Ci(p, c, r, 0.12, { fill: '#8a8f99', stroke: '#1a1c20', 'stroke-width': 1.5 });
  Ci(p, c, r, 0.06, { fill: '#e8f0ff' });
}
export function chair(p: SvgNode, c: number, r: number, ang: number | undefined) {
  const g = shadowed(p, { transform: rot(ang || 0, c + 0.5, r + 0.5) });
  R(g, c + 0.18, r + 0.18, 0.64, 0.64, {
    rx: 4,
    fill: '#5a4630',
    stroke: '#241a10',
    'stroke-width': 1.8,
  });
  R(g, c + 0.18, r + 0.1, 0.64, 0.16, { rx: 2, fill: '#3d2f1e' });
}
export function shelf(p: SvgNode, c: number, r: number, w: number, h: number) {
  const g = shadowed(p);
  R(g, c, r, w, h, { rx: 2, fill: '#4e3a26', stroke: '#1e150c', 'stroke-width': 2 });
  const long = w >= h,
    len = long ? w : h,
    n = Math.floor(len / 0.2),
    rnd = rng(Math.floor(c * 31 + r * 17 + 5));
  const cols = ['#7a2f2f', '#2f4a7a', '#6a5a2a', '#3a5a3a', '#5a3a6a', '#8a7a5a'];
  for (let i = 0; i < n; i++) {
    const col = cols[Math.floor(rnd() * cols.length)],
      off = 0.06 + (i * (len - 0.12)) / n,
      bw = ((len - 0.12) / n) * 0.8;
    if (long)
      R(g, c + off, r + h * 0.2, bw, h * 0.6, {
        fill: col,
        stroke: 'rgba(0,0,0,.4)',
        'stroke-width': 0.8,
      });
    else
      R(g, c + w * 0.2, r + off, w * 0.6, bw, {
        fill: col,
        stroke: 'rgba(0,0,0,.4)',
        'stroke-width': 0.8,
      });
  }
}
export function rug(
  p: SvgNode,
  c: number,
  r: number,
  w: number,
  h: number,
  fill: string,
  edge: string,
) {
  R(p, c, r, w, h, { rx: 3, fill: fill, stroke: edge, 'stroke-width': 2.5 });
  R(p, c + 0.12, r + 0.12, w - 0.24, h - 0.24, {
    rx: 2,
    fill: 'none',
    stroke: edge,
    'stroke-width': 1.2,
    opacity: 0.7,
  });
}
export function pallet(p: SvgNode, c: number, r: number, w: number, h: number) {
  const g = shadowed(p);
  R(g, c, r, w, h, { rx: 6, fill: '#7b6a43', stroke: '#33291a', 'stroke-width': 2 });
  R(g, c + 0.12, r + 0.1, w * 0.62, h - 0.2, {
    rx: 4,
    fill: '#4b4858',
    stroke: 'rgba(0,0,0,.4)',
    'stroke-width': 1.5,
  });
}
export function bucket(p: SvgNode, c: number, r: number) {
  const g = shadowed(p);
  Ci(g, c, r, 0.26, { fill: '#4d5560', stroke: '#14161a', 'stroke-width': 2 });
  Ci(g, c, r, 0.17, { fill: '#202328' });
}
export function glass(p: SvgNode, c: number, r: number, col: string | undefined) {
  Ci(p, c, r, 0.08, { fill: col || '#5f8b6c', stroke: 'rgba(0,0,0,.4)', 'stroke-width': 1 });
}
export function sack(p: SvgNode, c: number, r: number) {
  const g = shadowed(p);
  el(
    'ellipse',
    {
      cx: c * S,
      cy: r * S,
      rx: 0.34 * S,
      ry: 0.26 * S,
      fill: '#a99468',
      stroke: '#4a3c22',
      'stroke-width': 1.8,
    },
    g,
  );
  Ln(g, c - 0.12, r, c + 0.12, r, { stroke: 'rgba(0,0,0,.3)', 'stroke-width': 1.2 });
}
export function ropeCoil(p: SvgNode, c: number, r: number) {
  [0.3, 0.22, 0.14].forEach((k) =>
    Ci(p, c, r, k, { fill: 'none', stroke: '#b09a68', 'stroke-width': 2.4 }),
  );
}
// Cell: a pallet against the far wall and a bucket. door = side of the door (n/s/e/w).
export function cellInterior(p: SvgNode, c: number, r: number, w: number, h: number, door: string) {
  if (door === 'e') {
    pallet(p, c + 0.2, r + 0.3, 1.8, 0.85);
    bucket(p, c + w - 0.5, r + h - 0.5);
  } else if (door === 'w') {
    pallet(p, c + w - 2.0, r + 0.3, 1.8, 0.85);
    bucket(p, c + 0.5, r + h - 0.5);
  } else if (door === 's') {
    pallet(p, c + 0.3, r + 0.2, 1.9, 0.8);
    bucket(p, c + w - 0.5, r + 0.55);
  } else {
    pallet(p, c + 0.3, r + h - 1.0, 1.9, 0.8);
    bucket(p, c + w - 0.5, r + h - 0.55);
  }
}
// Corner stairs: 3×3 squares. mode: 'both' = up flight and down flight side by side; 'up' / 'down' = one wide flight.
// The labels come from the language catalog (maps.stairUp / maps.stairDown).
export function stairCorner(p: SvgNode, c: number, r: number, mode: 'both' | 'up' | 'down') {
  const g = shadowed(p);
  R(g, c, r, 3, 3, { fill: '#2f3238', stroke: '#14151a', 'stroke-width': 2 });
  const flights =
    mode === 'both'
      ? [
          { x: c + 0.05, w: 1.35, dir: 'up' },
          { x: c + 1.6, w: 1.35, dir: 'down' },
        ]
      : [{ x: c + 0.05, w: 2.9, dir: mode }];
  flights.forEach((f) => {
    const n = 9;
    for (let i = 0; i < n; i++) {
      const t = f.dir === 'up' ? i / (n - 1) : 1 - i / (n - 1),
        y0 = r + (3 * i) / n;
      R(g, f.x, y0 + 0.02, f.w, 3 / n - 0.04, {
        fill:
          'rgb(' +
          (95 + Math.round(t * 70)) +
          ',' +
          (98 + Math.round(t * 70)) +
          ',' +
          (108 + Math.round(t * 70)) +
          ')',
      });
      Ln(g, f.x, y0 + 0.03, f.x + f.w, y0 + 0.03, {
        stroke: 'rgba(255,255,255,.18)',
        'stroke-width': 1.3,
      });
      Ln(g, f.x, y0 + 3 / n - 0.02, f.x + f.w, y0 + 3 / n - 0.02, {
        stroke: 'rgba(0,0,0,.45)',
        'stroke-width': 1.5,
      });
    }
    Tx(
      p,
      f.x + f.w / 2,
      r + 1.62,
      f.dir === 'up' ? ctx.t('maps.stairUp') : ctx.t('maps.stairDown'),
      'label-s',
    );
  });
  if (mode === 'both') R(g, c + 1.4, r, 0.2, 3, { fill: '#15161b' });
}
// Window on the outer wall. side: n/s/w/e; pos = position along the wall; w = width.
export function windowAt(p: SvgNode, side: string, pos: number, w: number) {
  const horizontal = side === 'n' || side === 's';
  const fix = side === 'n' || side === 'w' ? 0 : horizontal ? FH : FW;
  const d = side === 'n' || side === 'w' ? 1 : -1;
  const pts: Array<[number, number]> = horizontal
    ? [
        [pos, fix],
        [pos + w, fix],
        [pos + w + 0.7, fix + 2.6 * d],
        [pos - 0.7, fix + 2.6 * d],
      ]
    : [
        [fix, pos],
        [fix, pos + w],
        [fix + 2.6 * d, pos + w + 0.7],
        [fix + 2.6 * d, pos - 0.7],
      ];
  el(
    'polygon',
    { points: pts.map((q) => q[0] * S + ',' + q[1] * S).join(' '), fill: 'rgba(190,205,235,.06)' },
    p,
  );
  if (horizontal)
    R(p, pos, fix, w, 0, {
      x: pos * S,
      y: fix * S - 7,
      width: w * S,
      height: 14,
      fill: '#243247',
      stroke: '#8b93a3',
      'stroke-width': 1.5,
    });
  else
    R(p, fix, pos, 0, w, {
      x: fix * S - 7,
      y: pos * S,
      width: 14,
      height: w * S,
      fill: '#243247',
      stroke: '#8b93a3',
      'stroke-width': 1.5,
    });
  for (let i = 1; i < 4; i++) {
    if (horizontal)
      Ln(p, pos + (w * i) / 4, fix - 0.17, pos + (w * i) / 4, fix + 0.17, {
        stroke: '#6b7280',
        'stroke-width': 1.4,
      });
    else
      Ln(p, fix - 0.17, pos + (w * i) / 4, fix + 0.17, pos + (w * i) / 4, {
        stroke: '#6b7280',
        'stroke-width': 1.4,
      });
  }
}
// Furniture of the corridor ring: corner stairs, windows on the outer wall, torches, drains.
export function drawRing(g: SvgNode, o: RingOptions) {
  if (o.stairNW) stairCorner(g, 0, 0, o.stairNW);
  if (o.stairSE) stairCorner(g, FW - 3, FH - 3, o.stairSE);
  (o.windows || []).forEach((w) => windowAt(g, w[0], w[1], 0.9));
  (o.lamps || []).forEach((l) => sconce(g, l[0], l[1]));
  (o.drains || []).forEach((d) => drain(g, d[0], d[1]));
  if (o.extra) o.extra(g);
}

/* ===================== FLOORS ===================== */

export const FLOORS = {
  stone(g: SvgNode, f: Floor, seed: number) {
    R(g, f[0], f[1], f[2], f[3], { fill: '#1b1d22' });
    const rnd = rng(seed),
      c = f[0],
      r = f[1],
      w = f[2],
      h = f[3];
    let y = 0;
    while (y < h - 1e-6) {
      let rh = Math.min(h - y, 0.55 + rnd() * 0.55);
      if (h - y - rh < 0.3) rh = h - y;
      let x = -rnd() * 0.5;
      while (x < w - 1e-6) {
        const x0 = Math.max(0, x);
        let x1 = Math.min(w, x + 0.7 + rnd() * 0.9);
        if (w - x1 < 0.35) x1 = w;
        const l = 29 + rnd() * 8,
          hue = 214 + Math.round(rnd() * 10),
          sat = 5 + Math.round(rnd() * 5);
        el(
          'rect',
          {
            x: (c + x0) * S + 1,
            y: (r + y) * S + 1,
            width: Math.max(2, (x1 - x0) * S - 2),
            height: Math.max(2, rh * S - 2),
            rx: 3,
            fill: 'hsl(' + hue + ' ' + sat + '% ' + l + '%)',
            stroke: 'rgba(255,255,255,.045)',
            'stroke-width': 1,
          },
          g,
        );
        x = x1;
      }
      y += rh;
    }
  },
  plank(g: SvgNode, f: Floor, seed: number) {
    R(g, f[0], f[1], f[2], f[3], { fill: '#241a11' });
    const rnd = rng(seed),
      c = f[0],
      r = f[1],
      w = f[2],
      h = f[3];
    for (let y = 0; y < h - 1e-6; y += 0.25) {
      const rh = Math.min(0.25, h - y);
      let x = -rnd() * 2.5;
      while (x < w - 1e-6) {
        const x0 = Math.max(0, x),
          x1 = Math.min(w, x + 1.6 + rnd() * 1.8),
          l = 24 + rnd() * 9;
        el(
          'rect',
          {
            x: (c + x0) * S + 0.6,
            y: (r + y) * S + 0.6,
            width: Math.max(2, (x1 - x0) * S - 1.2),
            height: Math.max(2, rh * S - 1.2),
            fill:
              'hsl(' +
              (26 + Math.round(rnd() * 6)) +
              ' ' +
              (22 + Math.round(rnd() * 8)) +
              '% ' +
              l +
              '%)',
          },
          g,
        );
        x = x1;
      }
    }
  },
  tile(g: SvgNode, f: Floor, seed: number) {
    R(g, f[0], f[1], f[2], f[3], { fill: '#2c3238' });
    const rnd = rng(seed);
    for (let i = 0; i < f[2]; i++)
      for (let j = 0; j < f[3]; j++) {
        el(
          'rect',
          {
            x: (f[0] + i) * S + 1.5,
            y: (f[1] + j) * S + 1.5,
            width: S - 3,
            height: S - 3,
            rx: 2,
            fill:
              'hsl(' +
              (195 + Math.round(rnd() * 12)) +
              ' 8% ' +
              (38 + Math.round(rnd() * 8)) +
              '%)',
          },
          g,
        );
      }
  },
  deck(g: SvgNode, f: Floor, seed: number) {
    R(g, f[0], f[1], f[2], f[3], { fill: '#23272d' });
    const rnd = rng(seed),
      c = f[0],
      r = f[1],
      w = f[2],
      h = f[3];
    let y = 0;
    while (y < h - 1e-6) {
      let rh = Math.min(h - y, 0.9 + rnd() * 0.7);
      if (h - y - rh < 0.5) rh = h - y;
      let x = -rnd();
      while (x < w - 1e-6) {
        const x0 = Math.max(0, x);
        let x1 = Math.min(w, x + 1.0 + rnd() * 1.3);
        if (w - x1 < 0.5) x1 = w;
        const moss = rnd() < 0.16;
        el(
          'rect',
          {
            x: (c + x0) * S + 1.2,
            y: (r + y) * S + 1.2,
            width: Math.max(2, (x1 - x0) * S - 2.4),
            height: Math.max(2, rh * S - 2.4),
            rx: 4,
            fill: moss
              ? 'hsl(100 12% 36%)'
              : 'hsl(' +
                (208 + Math.round(rnd() * 10)) +
                ' 6% ' +
                (38 + Math.round(rnd() * 9)) +
                '%)',
            stroke: 'rgba(255,255,255,.05)',
            'stroke-width': 1,
          },
          g,
        );
        x = x1;
      }
      y += rh;
    }
  },
};
