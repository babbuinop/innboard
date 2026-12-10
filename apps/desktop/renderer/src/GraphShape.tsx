import type { GraphKind } from './campaignGraph.js';

function polygon(sides: number, radius: number, turn = 0) {
  return Array.from({ length: sides }, (_, i) => {
    const angle = turn + (i * 2 * Math.PI) / sides - Math.PI / 2;
    return `${(Math.cos(angle) * radius).toFixed(1)},${(Math.sin(angle) * radius).toFixed(1)}`;
  }).join(' ');
}
const box = (w: number, h: number) =>
  `${-w / 2},${-h / 2} ${w / 2},${-h / 2} ${w / 2},${h / 2} ${-w / 2},${h / 2}`;
/** The kinds differ by shape, not by colour alone (the colour is the community). `null` is a circle. */
const SHAPES: Record<GraphKind, string | null> = {
  npc: null,
  location: polygon(4, 12, Math.PI / 4),
  item: polygon(3, 12),
  enemy: box(18, 18),
  'session-script': polygon(8, 15),
  'key-moment': polygon(5, 12),
  free: polygon(6, 11),
  dungeon: polygon(7, 12),
  map: box(24, 15),
  handout: box(15, 22),
};

export const KINDS = Object.keys(SHAPES) as GraphKind[];

export function Shape({ kind, fill }: { kind: GraphKind; fill: string }) {
  const points = SHAPES[kind];
  const common = { fill, stroke: 'currentColor', strokeWidth: 1.5 };
  return points ? <polygon points={points} {...common} /> : <circle r={9} {...common} />;
}
