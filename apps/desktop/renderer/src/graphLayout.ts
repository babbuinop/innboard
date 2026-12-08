import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationNodeDatum,
} from 'd3-force';
import Graph from 'graphology';
import louvain from 'graphology-communities-louvain';
import type { CampaignGraph } from './campaignGraph.js';

export interface GraphLayout {
  pos: Record<string, { x: number; y: number }>;
  /** The community of each node, numbered from 0. */
  comm: Record<string, number>;
}

interface SimNode extends SimulationNodeDatum {
  id: string;
  x: number;
  y: number;
}

const RING = 260;
const WIDTH = 880;
const HEIGHT = 580;

/** Louvain communities, then a force layout (300 ticks) with a weak pull of each node toward its community's place on a ring. */
export function layoutGraph({ nodes, edges }: CampaignGraph): GraphLayout {
  const g = new Graph({ type: 'undirected' });
  nodes.forEach((n) => g.addNode(n.id));
  for (const [a, b] of edges) if (a !== b && !g.hasEdge(a, b)) g.addEdge(a, b);
  const raw: Record<string, number | string> = g.size
    ? louvain(g)
    : Object.fromEntries(nodes.map((n) => [n.id, 0]));
  const numbers = new Map<number | string, number>();
  const comm: Record<string, number> = {};
  for (const [id, c] of Object.entries(raw)) {
    if (!numbers.has(c)) numbers.set(c, numbers.size);
    comm[id] = numbers.get(c)!;
  }
  const k = Math.max(numbers.size, 1);
  const anchor = (id: string) => {
    const a = (2 * Math.PI * comm[id]!) / k;
    return k > 1 ? { x: Math.cos(a) * RING, y: Math.sin(a) * RING } : { x: 0, y: 0 };
  };
  // A fixed seed: the same campaign is drawn the same way each time.
  let seed = 3;
  const rand = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const sim = nodes.map((n) => {
    const p = anchor(n.id);
    return { id: n.id, x: p.x + (rand() - 0.5) * 80, y: p.y + (rand() - 0.5) * 80 };
  });
  forceSimulation(sim)
    .force(
      'link',
      forceLink(edges.map(([source, target]) => ({ source, target })))
        .id((d) => (d as { id: string }).id)
        .distance(45)
        .strength(0.5),
    )
    .force('charge', forceManyBody().strength(-110))
    .force('collide', forceCollide(18))
    .force('x', forceX<SimNode>((d) => anchor(d.id).x).strength(0.07))
    .force('y', forceY<SimNode>((d) => anchor(d.id).y).strength(0.07))
    .stop()
    .tick(300);
  // Scaled to fit the drawing, centred.
  const xs = sim.map((n) => n.x);
  const ys = sim.map((n) => n.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = sim.length
    ? Math.min(WIDTH / Math.max(x1 - x0, 1), HEIGHT / Math.max(y1 - y0, 1))
    : 1;
  const pos: GraphLayout['pos'] = {};
  for (const n of sim)
    pos[n.id] = { x: 500 + (n.x - (x0 + x1) / 2) * scale, y: 350 + (n.y - (y0 + y1) / 2) * scale };
  return { pos, comm };
}
