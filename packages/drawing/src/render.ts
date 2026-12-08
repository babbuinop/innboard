// Renders a procedural level to SVG (a string), ported from the single-file browser map tool this platform grew out of.
//
// The render depends on the ROLE: the DM sees everything (switched-off reveals translucent, hidden areas with the fog
// pattern, the green frame of the players' view); everyone else gets a map where hidden areas are plain solid masonry
// and switched-off layers do not exist: they are not hidden with CSS, they are simply not there.
//
// Tokens are NOT in the SVG: the client draws them on top of the map. The two empty groups the original creates for
// them (auras with clip, tokens) remain: they are the attachment points and keep the output identical.
import { SvgNode, serializeChildren } from './svg.js';
import { Ci, FH, FLOORS, FW, Gr, Ln, R, S, WALL, ctx, el, shadowed, tr } from './primitives.js';
import type { Connection, Drawing, DrawnMapState, Floor, Light, Region, Viewer } from './types.js';

interface Cell {
  room: string;
  reg: Region;
}
interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  type: string;
}

/* ===================== GEOMETRY ===================== */

export function inRegion(rg: Region, c: number, r: number) {
  return rg.floors.some((f) => c >= f[0] && c < f[0] + f[2] && r >= f[1] && r < f[1] + f[3]);
}
export function regionAt(regions: Region[], c: number, r: number) {
  const rg = regions.find((x) => inRegion(x, c, r));
  return rg ? rg.id : null;
}

// Room grid: every square knows which room it belongs to. "merge" regions (ring, terrace) are one single room.
function buildRoomGrid(regs: Region[]) {
  const grid: Array<Array<Cell | null>> = [];
  for (let r = 0; r < FH; r++) grid.push(new Array<Cell | null>(FW).fill(null));
  regs.forEach((rg) =>
    rg.floors.forEach((f, i) => {
      const key = rg.merge ? rg.id : rg.id + ':' + i;
      for (let r = f[1]; r < f[1] + f[3]; r++)
        for (let c = f[0]; c < f[0] + f[2]; c++)
          if (r >= 0 && c >= 0 && r < FH && c < FW) grid[r]![c] = { room: key, reg: rg };
    }),
  );
  return grid;
}
// Walls: on the borders between one room and another (or void/masonry). Segments joined into long runs.
function wallSegments(grid: Array<Array<Cell | null>>) {
  const V: Record<string, string> = {},
    H: Record<string, string> = {};
  const at = (c: number, r: number) => (c < 0 || r < 0 || c >= FW || r >= FH ? null : grid[r]![c]!);
  const add = (map: Record<string, string>, key: string, type: string) => {
    if (!map[key] || type === 'w') map[key] = type;
  };
  for (let r = 0; r < FH; r++)
    for (let c = 0; c < FW; c++) {
      const a = grid[r]![c]!;
      if (!a) continue;
      const parapet = !!a.reg.parapet;
      let n = at(c + 1, r);
      if (!n || n.room !== a.room) add(V, c + 1 + ',' + r, !n && parapet ? 'p' : 'w');
      n = at(c - 1, r);
      if (!n || n.room !== a.room) add(V, c + ',' + r, !n && parapet ? 'p' : 'w');
      n = at(c, r + 1);
      if (!n || n.room !== a.room) add(H, c + ',' + (r + 1), !n && parapet ? 'p' : 'w');
      n = at(c, r - 1);
      if (!n || n.room !== a.room) add(H, c + ',' + r, !n && parapet ? 'p' : 'w');
    }
  const segs: Segment[] = [];
  const mergeLines = (map: Record<string, string>, vertical: boolean) => {
    const byLine: Record<string, number[]> = {};
    Object.keys(map).forEach((k) => {
      const p = k.split(',').map(Number),
        line = vertical ? p[0]! : p[1]!,
        pos = vertical ? p[1]! : p[0]!;
      (byLine[line + ':' + map[k]] = byLine[line + ':' + map[k]] || []).push(pos);
    });
    Object.keys(byLine).forEach((lk) => {
      const parts = lk.split(':'),
        line = Number(parts[0]),
        type = parts[1]!,
        arr = byLine[lk]!.sort((x: number, y: number) => x - y);
      let start = arr[0]!,
        prev = arr[0]!;
      for (let i = 1; i <= arr.length; i++) {
        if (i < arr.length && arr[i] === prev + 1) {
          prev = arr[i]!;
          continue;
        }
        segs.push(
          vertical
            ? { x1: line, y1: start, x2: line, y2: prev + 1, type: type }
            : { x1: start, y1: line, x2: prev + 1, y2: line, type: type },
        );
        if (i < arr.length) {
          start = arr[i]!;
          prev = arr[i]!;
        }
      }
    });
  };
  mergeLines(V, true);
  mergeLines(H, false);
  return segs;
}

/* ===================== FLOORS, WALLS, GRID, VOIDS ===================== */

function paintFloors(g: SvgNode, regs: Region[], seed: number) {
  regs.forEach((rg, i) =>
    rg.floors.forEach((f, j) => FLOORS[rg.style || 'stone'](g, f, seed + i * 13 + j * 5)),
  );
}
function wallShadows(g: SvgNode, floors: Floor[]) {
  const clip = el('clipPath', { id: 'floorclip' }, g);
  floors.forEach((f) => R(clip, f[0], f[1], f[2], f[3]));
  const grp = Gr(g, { 'clip-path': 'url(#floorclip)' });
  const blur = Gr(grp, { filter: 'url(#blur6)' });
  floors.forEach((f) =>
    R(blur, f[0], f[1], f[2], f[3], {
      fill: 'none',
      stroke: '#000',
      'stroke-width': 26,
      opacity: 0.55,
    }),
  );
  const dirt = Gr(grp, { opacity: 0.5 });
  R(dirt, -1, -1, FW + 2, FH + 2, { fill: '#fff', filter: 'url(#grain)' });
}
function drawWalls(g: SvgNode, segs: Segment[]) {
  segs.forEach((s) => {
    if (s.type === 'p') {
      Ln(g, s.x1, s.y1, s.x2, s.y2, {
        stroke: '#06070a',
        'stroke-width': 17,
        'stroke-linecap': 'square',
      });
      Ln(g, s.x1, s.y1, s.x2, s.y2, {
        stroke: '#6d7078',
        'stroke-width': 12,
        'stroke-linecap': 'square',
      });
      Ln(g, s.x1, s.y1, s.x2, s.y2, {
        stroke: 'rgba(255,255,255,.12)',
        'stroke-width': 3,
        'stroke-linecap': 'square',
      });
    } else {
      Ln(g, s.x1, s.y1, s.x2, s.y2, {
        stroke: '#050507',
        'stroke-width': WALL + 5,
        'stroke-linecap': 'square',
      });
      Ln(g, s.x1, s.y1, s.x2, s.y2, {
        stroke: 'url(#wallstone)',
        'stroke-width': WALL,
        'stroke-linecap': 'square',
      });
    }
  });
}
function gridOver(g: SvgNode, floors: Floor[]) {
  if (!ctx.options.grid) return;
  floors.forEach((f) => R(g, f[0], f[1], f[2], f[3], { fill: 'url(#gridpat)' }));
}
function drawVoid(g: SvgNode, v: Floor) {
  R(g, v[0], v[1], v[2], v[3], { fill: '#020306' });
  for (let i = 1; i < 6; i++)
    R(g, v[0] + i * 0.4, v[1] + i * 0.4, v[2] - i * 0.8, v[3] - i * 0.8, {
      fill: 'none',
      stroke: 'rgba(110,120,140,' + (0.13 - i * 0.02) + ')',
      'stroke-width': 1.6,
    });
  Ln(g, v[0] + 0.4, v[1] + 0.4, v[0] + v[2] / 2, v[1] + v[3] / 2, {
    stroke: 'rgba(110,120,140,.06)',
    'stroke-width': 1.2,
  });
  Ln(g, v[0] + v[2] - 0.4, v[1] + 0.4, v[0] + v[2] / 2, v[1] + v[3] / 2, {
    stroke: 'rgba(110,120,140,.06)',
    'stroke-width': 1.2,
  });
  Ln(g, v[0] + 0.4, v[1] + v[3] - 0.4, v[0] + v[2] / 2, v[1] + v[3] / 2, {
    stroke: 'rgba(110,120,140,.06)',
    'stroke-width': 1.2,
  });
  Ln(g, v[0] + v[2] - 0.4, v[1] + v[3] - 0.4, v[0] + v[2] / 2, v[1] + v[3] / 2, {
    stroke: 'rgba(110,120,140,.06)',
    'stroke-width': 1.2,
  });
}

/* ===================== DOORS AND GATES ===================== */

// Door leaves and gates. open = opened (forced for the DM's ghost preview).
function doorLeaf(g: SvgNode, k: Connection, fill: string, open: boolean) {
  const v = k.x1 === k.x2,
    len = (v ? k.y2 - k.y1 : k.x2 - k.x1) * S - 14,
    sw = k.swing || 1;
  const hx = v ? k.x1 * S : k.x1 * S + 7,
    hy = v ? k.y1 * S + 7 : k.y1 * S;
  const a = v
    ? { x: hx - 5, y: hy, width: 10, height: len }
    : { x: hx, y: hy - 5, width: len, height: 10 };
  const s = shadowed(g);
  el(
    'rect',
    Object.assign(
      {
        rx: 2,
        fill: fill,
        stroke: '#1b1e23',
        'stroke-width': 2,
        transform: open ? 'rotate(' + (v ? -85 * sw : 85 * sw) + ' ' + hx + ' ' + hy + ')' : null,
      },
      a,
    ),
    s,
  );
  return s;
}
function connection(g: SvgNode, k: Connection, forceOpen?: boolean) {
  const v = k.x1 === k.x2,
    len = v ? k.y2 - k.y1 : k.x2 - k.x1;
  const open =
    forceOpen === true || (forceOpen !== false && !!(k.layerOpen && ctx.layers[k.layerOpen]));
  const fill = '#575a63',
    stroke = '#25272c';
  if (v)
    el(
      'rect',
      {
        x: k.x1 * S - 12,
        y: k.y1 * S + 1,
        width: 24,
        height: len * S - 2,
        fill: fill,
        stroke: stroke,
        'stroke-width': 1.5,
      },
      g,
    );
  else
    el(
      'rect',
      {
        x: k.x1 * S + 1,
        y: k.y1 * S - 12,
        width: len * S - 2,
        height: 24,
        fill: fill,
        stroke: stroke,
        'stroke-width': 1.5,
      },
      g,
    );
  (
    [
      [k.x1, k.y1],
      [k.x2, k.y2],
    ] as const
  ).forEach((e) =>
    el(
      'rect',
      {
        x: e[0] * S - 7,
        y: e[1] * S - 7,
        width: 14,
        height: 14,
        rx: 2,
        fill: '#2f3238',
        stroke: '#0d0e11',
        'stroke-width': 1.5,
      },
      g,
    ),
  );
  if (k.kind === 'wood') {
    doorLeaf(g, k, '#8a6a3a', open);
  } else if (k.kind === 'cell') {
    doorLeaf(g, k, '#4a4f58', open);
  } else if (k.kind === 'iron' && !k.brokenBy) {
    doorLeaf(g, k, '#59606a', open);
  } else if (k.kind === 'gate') {
    const sw = k.swing || 1,
      bars = len * 3 + 1;
    const s = shadowed(g);
    if (!open) {
      if (v) Ln(s, k.x1, k.y1 + 0.1, k.x1, k.y2 - 0.1, { stroke: '#2c3138', 'stroke-width': 4 });
      else Ln(s, k.x1 + 0.1, k.y1, k.x2 - 0.1, k.y1, { stroke: '#2c3138', 'stroke-width': 4 });
      for (let i = 0; i < bars; i++) {
        const f = 0.1 + ((len - 0.2) * i) / (bars - 1);
        if (v)
          Ci(s, k.x1, k.y1 + f, 0.05, { fill: '#8a8f99', stroke: '#14161a', 'stroke-width': 1 });
        else Ci(s, k.x1 + f, k.y1, 0.05, { fill: '#8a8f99', stroke: '#14161a', 'stroke-width': 1 });
      }
    } else {
      [0, 1].forEach((side) => {
        const hx = side === 0 ? k.x1 : k.x2,
          hy = side === 0 ? k.y1 : k.y2,
          L = len / 2 - 0.05;
        const ex = v ? hx + sw * L : hx,
          ey = v ? hy : hy + sw * L;
        Ln(s, hx, hy, ex, ey, { stroke: '#2c3138', 'stroke-width': 4 });
        for (let i = 1; i < 5; i++)
          Ci(s, hx + ((ex - hx) * i) / 5, hy + ((ey - hy) * i) / 5, 0.04, { fill: '#8a8f99' });
      });
    }
  }
  if (k.kind === 'cell' && !open)
    R(
      g,
      v ? k.x1 - 0.06 : k.x1 + len / 2 - 0.15,
      v ? k.y1 + len / 2 - 0.15 : k.y1 - 0.06,
      v ? 0.12 : 0.3,
      v ? 0.3 : 0.12,
      { fill: '#14161a' },
    );
}
function brokenIron(g: SvgNode, k: Connection) {
  const s = shadowed(g);
  el(
    'rect',
    {
      x: k.x1 * S - 5,
      y: k.y1 * S + 6,
      width: 10,
      height: 6,
      fill: '#59606a',
      stroke: '#1b1e23',
      'stroke-width': 1.5,
    },
    s,
  );
  el(
    'rect',
    {
      x: k.x1 * S - 5,
      y: k.y2 * S - 12,
      width: 10,
      height: 6,
      fill: '#59606a',
      stroke: '#1b1e23',
      'stroke-width': 1.5,
    },
    s,
  );
  el(
    'rect',
    {
      x: k.x1 * S - 6,
      y: k.y1 * S + 12,
      width: 12,
      height: 1.5 * S,
      rx: 2,
      fill: '#59606a',
      stroke: '#1b1e23',
      'stroke-width': 2,
      transform: 'rotate(-62 ' + k.x1 * S + ' ' + (k.y1 * S + 12) + ')',
    },
    s,
  );
  el(
    'rect',
    {
      x: (k.x1 + 1.3) * S,
      y: (k.y1 + 1.55) * S,
      width: 0.95 * S,
      height: 0.3 * S,
      rx: 2,
      fill: '#59606a',
      stroke: '#1b1e23',
      'stroke-width': 2,
      transform: 'rotate(22 ' + (k.x1 + 1.3) * S + ' ' + (k.y1 + 1.55) * S + ')',
    },
    s,
  );
  (
    [
      [0.5, 1.9],
      [1.0, 0.2],
      [2.4, 1.0],
      [1.6, 2.3],
    ] as const
  ).forEach((d, i) =>
    R(g, k.x1 + d[0], k.y1 + d[1], 0.14, 0.1, {
      fill: '#6b7079',
      transform: 'rotate(' + i * 37 + ' ' + (k.x1 + d[0]) * S + ' ' + (k.y1 + d[1]) * S + ')',
    }),
  );
}
function intactIron(g: SvgNode, k: Connection) {
  const len = k.y2 - k.y1,
    s = shadowed(g);
  el(
    'rect',
    {
      x: k.x1 * S - 6,
      y: k.y1 * S + 6,
      width: 12,
      height: len * S - 12,
      rx: 2,
      fill: '#59606a',
      stroke: '#1b1e23',
      'stroke-width': 2,
    },
    s,
  );
  for (let i = 0; i < 5; i++)
    Ci(s, k.x1, k.y1 + 0.3 + (i * (len - 0.6)) / 4, 0.04, { fill: '#2c3138' });
  el(
    'rect',
    { x: k.x1 * S - 3, y: (k.y1 + len / 2 - 0.45) * S, width: 6, height: 0.2 * S, fill: '#14161a' },
    s,
  );
}

/* ===================== LIGHTS ===================== */

function lighting(
  g: SvgNode,
  W: number,
  H: number,
  lights: Light[],
  defs: SvgNode,
  ambient: number,
) {
  if (!ctx.options.lights || ambient <= 0) return;
  const mask = el(
    'mask',
    { id: 'lightmask', maskUnits: 'userSpaceOnUse', x: -S, y: -S, width: W, height: H },
    defs,
  );
  el('rect', { x: -S, y: -S, width: W, height: H, fill: '#fff' }, mask);
  lights.forEach((l) => Ci(mask, l[0], l[1], l[2], { fill: 'url(#lightpunch)' }));
  el(
    'rect',
    {
      x: -S,
      y: -S,
      width: W,
      height: H,
      fill: '#04050a',
      opacity: ambient,
      mask: 'url(#lightmask)',
      'pointer-events': 'none',
    },
    g,
  );
  const tint = Gr(g, { 'clip-path': 'url(#floorclip)', 'pointer-events': 'none' });
  lights.forEach((l) => {
    if (l[3] !== 'day')
      Ci(tint, l[0], l[1], l[2] * 0.95, { fill: l[3] === 'cool' ? 'url(#cool)' : 'url(#warm)' });
  });
}

// Framing: in the players' view the map fits only the visible areas.
function cropOf(regs: Region[]) {
  if (!regs.length) return { c0: 0, r0: 0, c1: FW, r1: FH };
  let c0 = FW,
    r0 = FH,
    c1 = 0,
    r1 = 0;
  regs.forEach((rg) =>
    rg.floors.forEach((f) => {
      c0 = Math.min(c0, f[0]);
      r0 = Math.min(r0, f[1]);
      c1 = Math.max(c1, f[0] + f[2]);
      r1 = Math.max(r1, f[1] + f[3]);
    }),
  );
  return {
    c0: Math.max(0, c0 - 1),
    r0: Math.max(0, r0 - 1),
    c1: Math.min(FW, c1 + 1),
    r1: Math.min(FH, r1 + 1),
  };
}

function buildDefs(defs: SvgNode) {
  const ws = el(
    'pattern',
    { id: 'wallstone', width: 20, height: 10, patternUnits: 'userSpaceOnUse' },
    defs,
  );
  el('rect', { width: 20, height: 10, fill: '#4b4d54' }, ws);
  el('rect', { width: 10, height: 5, fill: '#51535b' }, ws);
  el('rect', { x: 10, y: 5, width: 10, height: 5, fill: '#46484f' }, ws);
  el(
    'path',
    {
      d: 'M0 0H20M0 5H20M0 0V5M10 0V5M5 5V10M15 5V10',
      stroke: '#222328',
      'stroke-width': 1.1,
      fill: 'none',
    },
    ws,
  );
  const gp = el(
    'pattern',
    { id: 'gridpat', width: S, height: S, patternUnits: 'userSpaceOnUse' },
    defs,
  );
  el(
    'path',
    {
      d: 'M' + S + ' 0V' + S + 'H0',
      stroke: 'rgba(255,255,255,.11)',
      'stroke-width': 1,
      fill: 'none',
    },
    gp,
  );
  const fp = el(
    'pattern',
    {
      id: 'fogpat',
      width: 12,
      height: 12,
      patternUnits: 'userSpaceOnUse',
      patternTransform: 'rotate(45)',
    },
    defs,
  );
  el('rect', { width: 12, height: 12, fill: 'rgba(5,6,10,.7)' }, fp);
  el(
    'line',
    { x1: 0, y1: 0, x2: 0, y2: 12, stroke: 'rgba(201,185,138,.35)', 'stroke-width': 3 },
    fp,
  );
  const sh = el(
    'filter',
    { id: 'shadow', x: '-25%', y: '-25%', width: '160%', height: '160%' },
    defs,
  );
  el('feGaussianBlur', { in: 'SourceAlpha', stdDeviation: 2.3, result: 'b' }, sh);
  el('feOffset', { in: 'b', dx: 2, dy: 3, result: 'o' }, sh);
  const ct = el('feComponentTransfer', { in: 'o', result: 's' }, sh);
  el('feFuncA', { type: 'linear', slope: 0.6 }, ct);
  const mg = el('feMerge', {}, sh);
  el('feMergeNode', { in: 's' }, mg);
  el('feMergeNode', { in: 'SourceGraphic' }, mg);
  const bl = el(
    'filter',
    { id: 'blur6', x: '-20%', y: '-20%', width: '140%', height: '140%' },
    defs,
  );
  el('feGaussianBlur', { stdDeviation: 6 }, bl);
  const gr = el('filter', { id: 'grain', x: 0, y: 0, width: '100%', height: '100%' }, defs);
  el(
    'feTurbulence',
    { type: 'fractalNoise', baseFrequency: 0.85, numOctaves: 2, seed: 4, result: 'n' },
    gr,
  );
  el(
    'feColorMatrix',
    { in: 'n', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 -0.34' },
    gr,
  );
  const lp = el('radialGradient', { id: 'lightpunch' }, defs);
  [
    ['0%', 1],
    ['45%', 0.85],
    ['75%', 0.35],
    ['100%', 0],
  ].forEach((s) => el('stop', { offset: s[0], 'stop-color': '#000', 'stop-opacity': s[1] }, lp));
  const wm = el('radialGradient', { id: 'warm' }, defs);
  el('stop', { offset: '0%', 'stop-color': '#ffb85a', 'stop-opacity': 0.2 }, wm);
  el('stop', { offset: '100%', 'stop-color': '#ffb85a', 'stop-opacity': 0 }, wm);
  const cl = el('radialGradient', { id: 'cool' }, defs);
  el('stop', { offset: '0%', 'stop-color': '#a8c4ff', 'stop-opacity': 0.2 }, cl);
  el('stop', { offset: '100%', 'stop-color': '#a8c4ff', 'stop-opacity': 0 }, cl);
}

/* ===================== LEVEL RENDER ===================== */

// `D` = the drawing (regions, connections, draw, layers…). `level` = the level state (areas, reveals, options, name, caption).
// Returns { viewBox, inner, svg }: `inner` is the children only (handy for comparisons), `svg` the complete element.
export function renderLevel(
  D: Drawing,
  level: DrawnMapState,
  viewer: Viewer,
  t: (key: string) => string,
) {
  ctx.layers = level.overlays;
  ctx.options = level.options;
  ctx.t = t;
  try {
    return build(D, level, viewer === 'gm' ? 'dm' : 'player', t);
  } finally {
    ctx.layers = {};
    ctx.options = {};
    ctx.t = (key) => key;
  }
}

function build(
  D: Drawing,
  level: DrawnMapState,
  mode: 'dm' | 'player',
  t: (key: string) => string,
) {
  const vis = (id: string) => level.areas[id] !== false;
  const regs = D.regions.filter((r) => mode === 'dm' || vis(r.id));
  const ids = regs.map((r) => r.id);
  const floors = regs.reduce((a: Floor[], r) => a.concat(r.floors), []);
  const grid = buildRoomGrid(regs);
  const full = { c0: 0, r0: 0, c1: FW, r1: FH };
  const pcrop = cropOf(D.regions.filter((r) => vis(r.id)));
  const crop = mode === 'dm' ? full : pcrop;

  const vx = (crop.c0 + 1) * S - 1.0 * S,
    vy = (crop.r0 + 1) * S - 1.0 * S;
  const vw = (crop.c1 - crop.c0) * S + 1.5 * S,
    vh = (crop.r1 - crop.r0) * S + 2.0 * S;
  const viewBox = vx + ' ' + vy + ' ' + vw + ' ' + vh;

  const svg = new SvgNode('svg');
  const defs = el('defs', {}, svg);
  buildDefs(defs);
  el(
    'rect',
    { x: vx - 400, y: vy - 400, width: vw + 800, height: vh + 800, fill: D.bg || '#0a0b0e' },
    svg,
  );
  const g = Gr(svg, { transform: 'translate(' + S + ' ' + S + ')' });

  // solid masonry over the whole footprint: hidden areas and unused space look full, not empty
  R(g, 0, 0, FW, FH, { fill: 'url(#wallstone)' });
  R(g, 0, 0, FW, FH, { fill: 'rgba(4,5,9,.5)' });
  (D.voids || []).forEach((v) => drawVoid(g, v));

  paintFloors(g, regs, D.seed);
  wallShadows(g, floors);
  gridOver(g, floors);
  drawWalls(g, wallSegments(grid));
  D.connections.forEach((k) => {
    if (!k.regs.some((id) => ids.indexOf(id) >= 0)) return;
    if (k.brokenBy) {
      // an iron door that a reveal layer breaks down: intact while the layer is off, wreckage when it is on
      const broken = !!ctx.layers[k.brokenBy];
      connection(g, k, false);
      (broken ? brokenIron : intactIron)(g, k);
      if (!broken && mode === 'dm') brokenIron(Gr(g, { opacity: 0.3, class: 'ghost' }), k);
      return;
    }
    connection(g, k);
    if (k.layerOpen && !ctx.layers[k.layerOpen] && mode === 'dm')
      connection(Gr(g, { opacity: 0.3, class: 'ghost' }), k, true);
  });
  regs.forEach((r) => D.draw[r.id]!(r.tx ? Gr(g, { transform: tr(r.tx[0], r.tx[1]) }) : g));
  lighting(
    g,
    (FW + 3) * S,
    (FH + 3) * S,
    regs.reduce((a: Light[], r) => a.concat(r.lights || []), []),
    defs,
    D.ambient === undefined ? 0.42 : D.ambient,
  );
  D.layers(g, mode);

  if (mode === 'dm') {
    D.regions.forEach((r) => {
      if (vis(r.id)) return;
      r.floors.forEach((f) =>
        R(g, f[0], f[1], f[2], f[3], {
          fill: 'url(#fogpat)',
          stroke: 'rgba(201,185,138,.7)',
          'stroke-width': 2,
          'stroke-dasharray': '7 5',
        }),
      );
    });
    if (pcrop.c0 !== 0 || pcrop.r0 !== 0 || pcrop.c1 !== FW || pcrop.r1 !== FH) {
      R(g, pcrop.c0, pcrop.r0, pcrop.c1 - pcrop.c0, pcrop.r1 - pcrop.r0, {
        fill: 'none',
        stroke: 'rgba(143,194,166,.85)',
        'stroke-width': 3,
        'stroke-dasharray': '12 8',
        'pointer-events': 'none',
      });
    }
  }
  // Attachment points for the tokens (drawn by the client): auras clipped to the floors, then the tokens.
  Gr(g, { 'clip-path': 'url(#floorclip)' });
  Gr(g);

  if (ctx.options.coords) {
    for (let i = crop.c0; i < crop.c1; i++) {
      const x = el(
        'text',
        { x: (i + 1.5) * S, y: (crop.r0 + 1) * S - 0.4 * S, class: 'coord' },
        svg,
      );
      x.textContent = String(i + 1);
    }
    for (let j = crop.r0; j < crop.r1; j++) {
      const x = el(
        'text',
        { x: (crop.c0 + 1) * S - 0.5 * S, y: (j + 1.5) * S + 4, class: 'coord' },
        svg,
      );
      x.textContent = String.fromCharCode(65 + j);
    }
  }
  const cap = el(
    'text',
    { x: (crop.c0 + 1) * S, y: (crop.r1 + 1) * S + 0.7 * S, class: 'caption' },
    svg,
  );
  cap.textContent = t('maps.gridCaption');
  const ti = el(
    'text',
    { x: (crop.c1 + 1) * S, y: (crop.r1 + 1) * S + 0.7 * S, class: 'caption-r' },
    svg,
  );
  ti.textContent = mode === 'dm' ? level.name : level.caption; // players only get the floor: room names may be hidden

  const inner = serializeChildren(svg);
  return {
    viewBox,
    inner,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" class="map-svg" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${t('maps.ariaLabel')}">${inner}</svg>`,
  };
}
