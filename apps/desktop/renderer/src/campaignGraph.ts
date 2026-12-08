import type { NoteIndexEntryResponse } from '@innboard/contracts';
import type { NoteKind } from '@innboard/domain';

export type GraphKind = NoteKind | 'dungeon' | 'map' | 'handout';
export interface GraphNode {
  id: string;
  kind: GraphKind;
  name: string;
}
export interface CampaignGraph {
  nodes: GraphNode[];
  edges: [string, string][];
}

export const nodeId = (kind: GraphKind, name: string) =>
  `${kind === 'dungeon' || kind === 'map' || kind === 'handout' ? kind : 'note'}:${name}`;

/** Every note is a dot; a dungeon, map or handout is one only when a link reaches it. An edge per resolved link. */
export function buildGraph(index: NoteIndexEntryResponse[]): CampaignGraph {
  const nodes = new Map<string, GraphNode>();
  for (const note of index) {
    const id = nodeId(note.kind, note.name);
    nodes.set(id, { id, kind: note.kind, name: note.name });
  }
  const edges = new Map<string, [string, string]>();
  for (const note of index) {
    const from = nodeId(note.kind, note.name);
    for (const { resolved } of note.links) {
      if (!resolved) continue;
      const to = `${resolved.type}:${resolved.name}`;
      if (to === from) continue;
      if (!nodes.has(to))
        nodes.set(to, {
          id: to,
          kind: resolved.type === 'note' ? 'free' : resolved.type,
          name: resolved.name,
        });
      const [a, b] = from < to ? [from, to] : [to, from];
      edges.set(`${a}|${b}`, [a, b]);
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** The node and what it links or is linked from, one hop. */
export function focusGraph(graph: CampaignGraph, id: string): CampaignGraph {
  const keep = new Set([id]);
  for (const [a, b] of graph.edges) {
    if (a === id) keep.add(b);
    if (b === id) keep.add(a);
  }
  return {
    nodes: graph.nodes.filter((node) => keep.has(node.id)),
    edges: graph.edges.filter(([a, b]) => keep.has(a) && keep.has(b)),
  };
}
