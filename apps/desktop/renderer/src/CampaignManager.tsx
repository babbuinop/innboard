import { useEffect, useMemo, useRef, useState } from 'react';
import { GripVertical, Lock, LockOpen } from 'lucide-react';
import type { Api } from '@innboard/client';
import type { NoteIndexEntryResponse, SceneMarksResponse } from '@innboard/contracts';
import {
  keyMomentOf,
  orderBetween,
  setNoteField,
  sortKeyMoments,
  splitScenes,
  type KeyMoment,
  type Scene,
} from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';
import { FolderTree } from './FolderTree.js';
import { HoverRow, NotePreviewProvider } from './NoteHover.js';
import { useNoteHover } from './noteHoverContext.js';
import { buildGraph, focusGraph, nodeId, type GraphNode } from './campaignGraph.js';
import { KINDS, Shape } from './GraphShape.js';
import { layoutGraph, type GraphLayout } from './graphLayout.js';
import type { NoteTarget } from './NotePreview.js';

export interface CampaignManagerProps {
  /** Which campaign's open folders to remember. */
  campaignId: string;
  api: Api;
  /** A dot or a file: the console opens its editor. */
  onOpen(target: NoteTarget): void;
  /** A scene can be marked played only while a session runs; a mark can be taken away any time. */
  sessionLive: boolean;
}

const GRAPH_COLOURS = 6; // --graph-1 … --graph-6 in tokens.css; more communities reuse them by index.
const hue = (community: number) => `var(--graph-${(community % GRAPH_COLOURS) + 1})`;

type Point = { x: number; y: number };
function hullOf(points: Point[]): Point[] {
  if (points.length < 3) return points;
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0)
        out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

const NO_NOTES: NoteIndexEntryResponse[] = [];

const targetOf = (node: GraphNode): NoteTarget => ({
  type:
    node.kind === 'dungeon' || node.kind === 'map' || node.kind === 'handout' ? node.kind : 'note',
  name: node.name,
});

function GraphView({
  nodes,
  edges,
  layout,
  selected,
  label,
  onOpen,
}: {
  nodes: GraphNode[];
  edges: [string, string][];
  layout: GraphLayout;
  selected: string | null;
  label: string;
  onOpen(node: GraphNode): void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<string | null>(null);
  const drag = useRef<Point | null>(null);
  useEffect(() => {
    const el = svg.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const zoom = Math.exp(-event.deltaY * 0.0015);
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(
        el.getScreenCTM()!.inverse(),
      );
      setView(({ x, y, k }) => {
        const next = Math.min(6, Math.max(0.4, k * zoom));
        return { k: next, x: p.x - ((p.x - x) * next) / k, y: p.y - ((p.y - y) * next) / k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const neighbours = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const [a, b] of edges) {
      map.set(a, (map.get(a) ?? new Set()).add(b));
      map.set(b, (map.get(b) ?? new Set()).add(a));
    }
    return map;
  }, [edges]);
  const hulls = useMemo(() => {
    const groups = new Map<number, Point[]>();
    for (const node of nodes) {
      const p = layout.pos[node.id];
      const c = layout.comm[node.id];
      if (p && c !== undefined) groups.set(c, [...(groups.get(c) ?? []), p]);
    }
    return [...groups]
      .filter(([, points]) => points.length > 1)
      .map(([c, points]) => ({ c, points: hullOf(points) }));
  }, [nodes, layout]);
  const preview = useNoteHover();
  const lit = hover ?? selected;
  const near = lit ? new Set([lit, ...(neighbours.get(lit) ?? [])]) : null;
  const labelAll = nodes.length <= 30 || view.k >= 1.8;

  return (
    <svg
      ref={svg}
      viewBox="0 0 1000 700"
      role="group"
      aria-label={label}
      data-testid="manager-graph"
      className="size-full touch-none select-none"
      onPointerDown={(event) => {
        drag.current = { x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const scale = svg.current!.getScreenCTM()!.a;
        const dx = (event.clientX - drag.current.x) / scale;
        const dy = (event.clientY - drag.current.y) / scale;
        drag.current = { x: event.clientX, y: event.clientY };
        setView((old) => ({ ...old, x: old.x + dx, y: old.y + dy }));
      }}
      onPointerUp={() => (drag.current = null)}
    >
      <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
        {hulls.map(({ c, points }) => (
          <path
            key={c}
            d={`M${points.map((p) => `${p.x},${p.y}`).join('L')}Z`}
            fill={hue(c)}
            stroke={hue(c)}
            strokeWidth={nodes.length > 80 ? 28 : 44}
            strokeLinejoin="round"
            opacity={0.18}
          />
        ))}
        {edges.map(([a, b]) => {
          const pa = layout.pos[a];
          const pb = layout.pos[b];
          if (!pa || !pb) return null;
          const bright = near ? a === lit || b === lit : false;
          return (
            <line
              key={`${a}|${b}`}
              x1={pa.x}
              y1={pa.y}
              x2={pb.x}
              y2={pb.y}
              stroke="currentColor"
              strokeWidth={bright ? 2 : 1}
              opacity={near ? (bright ? 0.9 : 0.1) : 0.35}
              className="text-muted-foreground"
            />
          );
        })}
        {nodes.map((node) => {
          const p = layout.pos[node.id];
          if (!p) return null;
          const card = preview(targetOf(node).type === 'note' ? node.name : null);
          return (
            <g
              key={node.id}
              transform={`translate(${p.x} ${p.y})`}
              opacity={near && !near.has(node.id) ? 0.2 : 1}
              role="button"
              tabIndex={0}
              aria-label={node.name}
              data-testid={`graph-node-${node.id}`}
              className="cursor-pointer text-foreground"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => onOpen(node)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onOpen(node);
                }
              }}
              onPointerEnter={(event) => {
                setHover(node.id);
                card.onPointerEnter?.(event);
              }}
              onPointerLeave={() => {
                setHover(null);
                card.onPointerLeave?.();
              }}
              onFocus={(event) => {
                setHover(node.id);
                card.onFocus?.(event);
              }}
              onBlur={(event) => {
                setHover(null);
                card.onBlur?.(event);
              }}
            >
              {/* A 44 px target around the dot, whatever the zoom. */}
              <circle r={22} fill="transparent" />
              {node.id === selected && (
                <circle
                  r={22}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                />
              )}
              <Shape kind={node.kind} fill={hue(layout.comm[node.id] ?? 0)} />
              {(labelAll || (near?.has(node.id) ?? false)) && (
                <text
                  y={36}
                  textAnchor="middle"
                  fontSize={15} /* ~12 px rendered at the graph's scale */
                  className={`pointer-events-none ${node.id === lit ? 'fill-foreground' : 'fill-foreground-secondary'}`}
                  style={{ paintOrder: 'stroke', stroke: 'var(--background)', strokeWidth: 3 }}
                >
                  {node.name}
                </text>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/**
 * The studio's home (spec 0.9, "The Campaign manager"): the notes by folder, the graph of how notes, maps and
 * handouts link, and the session scripts. Picking a script narrows the graph to it and what it links; picking a dot
 * or a file opens it.
 */
export function CampaignManager({ api, onOpen, sessionLive, campaignId }: CampaignManagerProps) {
  const { t } = useTranslation(['notes']);
  const [index, setIndex] = useState<NoteIndexEntryResponse[] | null>(null);
  const [scenes, setScenes] = useState<Record<string, Scene[]>>({});
  const [played, setPlayed] = useState<SceneMarksResponse | null>(null);
  /** The current script when the manager opened: marking a scene must not move the focus. */
  const [startScript, setStartScript] = useState<string | null>(null);
  /** `undefined`: not chosen yet, so the first session script; `null`: the whole campaign. */
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const [moments, setMoments] = useState<KeyMoment[]>([]);
  /** Bumped after a lock or a move: the notes are read again. */
  const [reload, setReload] = useState(0);
  const [momentError, setMomentError] = useState(false);
  const items = useRef<Record<string, HTMLLIElement | null>>({});

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [list, marks] = await Promise.all([
        api.notes(),
        // Without marks the manager still works: it opens on the first script and shows none played.
        api.sceneMarks().catch(() => null),
      ]);
      if (!alive) return;
      setPlayed(marks);
      setStartScript(marks?.current ?? null);
      setIndex(list);
      const scripts = list.filter((note) => note.kind === 'session-script');
      const [read, moved] = await Promise.all([
        Promise.all(scripts.map((note) => api.readNote(note.name))),
        Promise.all(
          list.filter((note) => note.kind === 'key-moment').map((note) => api.readNote(note.name)),
        ),
      ]);
      if (!alive) return;
      setScenes(Object.fromEntries(read.map((note) => [note.name, splitScenes(note.content)])));
      setMoments(sortKeyMoments(moved.map((note) => keyMomentOf(note.name, note.content))));
    })().catch(() => alive && setIndex((old) => old ?? []));
    return () => {
      alive = false;
    };
  }, [api, reload]);

  /** Rewrites one field of one key moment, from the file as it is now, and never touches another note. */
  const rewrite = async (name: string, key: string, value: string | null) => {
    setMomentError(false);
    try {
      const note = await api.readNote(name);
      await api.saveNote(name, setNoteField(note.content, key, value));
      setReload((n) => n + 1);
    } catch {
      setMomentError(true);
    }
  };
  /** Dropped at `toIndex` of the others: its order goes between theirs. */
  const move = (name: string, toIndex: number) => {
    const others = moments.filter((moment) => moment.name !== name);
    const at = Math.max(0, Math.min(toIndex, others.length));
    if (at === moments.findIndex((moment) => moment.name === name)) return;
    void rewrite(name, 'order', String(orderBetween(others[at - 1]?.order, others[at]?.order)));
  };
  /** Where a pointer released at `y` falls among the other moments. */
  const dropIndex = (name: string, y: number) =>
    moments.filter((moment) => {
      const box = items.current[moment.name]?.getBoundingClientRect();
      return moment.name !== name && box !== undefined && y > box.top + box.height / 2;
    }).length;

  const scripts = useMemo(
    () =>
      (index ?? [])
        .filter((note) => note.kind === 'session-script')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [index],
  );
  const full = useMemo(() => buildGraph(index ?? []), [index]);
  const focusId =
    chosen === undefined
      ? (() => {
          const name = startScript ?? scripts[0]?.name;
          return name ? nodeId('session-script', name) : null;
        })()
      : chosen;
  const focused =
    focusId !== null && full.nodes.some((node) => node.id === focusId) ? focusId : null;
  const shown = useMemo(() => (focused ? focusGraph(full, focused) : full), [full, focused]);
  // The layout runs here, on the manager's own screen, never while a note is being typed.
  const layout = useMemo(() => layoutGraph(shown), [shown]);
  const inGraph = new Set(shown.nodes.map((node) => node.id));
  const folders = [...new Set((index ?? []).map((note) => note.folder))].sort();
  const isPlayed = (script: string, scene: string) =>
    played?.marks.some((mark) => mark.script === script && mark.scene === scene) ?? false;
  const toggle = (script: string, scene: string, now: boolean) =>
    api
      .setSceneMark({ script, scene, played: now })
      .catch(() => undefined)
      .then(() => api.sceneMarks())
      .then(setPlayed, () => undefined);
  const focusedName = full.nodes.find((node) => node.id === focused)?.name;

  return (
    <NotePreviewProvider
      api={api}
      index={index ?? NO_NOTES}
      onOpen={(name) => onOpen({ type: 'note', name })}
    >
      <main className="flex h-full min-h-0" data-testid="campaign-manager">
        <h1 className="sr-only">{t('manager.title')}</h1>
        <FolderTree
          campaignId={campaignId}
          scope="manager"
          label={t('tree.label')}
          testId="manager-tree"
          tour="manager-tree"
          folders={folders}
          folderLabel={(folder) => (folder === '' ? t('tree.top') : folder)}
          count={(folder) => (index ?? []).filter((note) => note.folder === folder).length}
          activeFolder={
            (index ?? []).find((note) => nodeId(note.kind, note.name) === focused)?.folder ?? null
          }
          empty={<p className="text-sm text-foreground-secondary">{t('tree.empty')}</p>}
          renderNotes={(folder) =>
            (index ?? [])
              .filter((note) => note.folder === folder)
              .map((note) => (
                <HoverRow key={note.name} name={note.name}>
                  {(hover) => (
                    <Button
                      variant="ghost"
                      className="h-auto min-h-11 min-w-0 flex-1 justify-start gap-2 whitespace-normal py-1 text-left"
                      data-tree-row
                      data-testid={`manager-note-${note.name}`}
                      onClick={() => onOpen({ type: 'note', name: note.name })}
                      {...hover}
                    >
                      <span
                        className={`size-2 shrink-0 rounded-full ${inGraph.has(nodeId(note.kind, note.name)) ? 'bg-primary' : 'border-2 border-input'}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 break-words">{note.name}</span>
                      {inGraph.has(nodeId(note.kind, note.name)) && (
                        <span className="sr-only">{t('manager.inGraph')}</span>
                      )}
                    </Button>
                  )}
                </HoverRow>
              ))
          }
        />

        {/* Below xl the scripts and timeline go under the graph, so a small window keeps a usable map. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col xl:flex-row">
          <section
            aria-label={t('manager.graph')}
            className="relative min-h-0 min-w-0 flex-1"
            data-tour="manager-graph"
          >
            <div className="absolute inset-x-3 top-3 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-2">
              <p className="mr-auto text-sm" role="status" data-testid="manager-focus">
                {focusedName ? t('manager.focused', { name: focusedName }) : t('manager.all')}
              </p>
              <Button
                size="touch"
                variant="outline"
                disabled={!focused}
                data-testid="manager-show-all"
                onClick={() => setChosen(null)}
              >
                {t('manager.showAll')}
              </Button>
              <ul
                aria-label={t('manager.legend')}
                className="flex w-full flex-wrap gap-x-3 text-xs text-muted-foreground"
              >
                {KINDS.map((kind) => (
                  <li key={kind} className="flex items-center gap-1">
                    <svg
                      viewBox="-16 -16 32 32"
                      className="size-4 text-foreground"
                      aria-hidden="true"
                    >
                      <Shape kind={kind} fill="none" />
                    </svg>
                    {t(
                      kind === 'dungeon' || kind === 'map' || kind === 'handout'
                        ? `manager.kind.${kind}`
                        : `kind.${kind}`,
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <GraphView
              // Another focus is another picture: it starts from the whole of it.
              key={focused ?? 'all'}
              nodes={shown.nodes}
              edges={shown.edges}
              layout={layout}
              selected={focused}
              label={t('manager.graph')}
              onOpen={(node) => onOpen(targetOf(node))}
            />
          </section>

          <div className="flex h-48 shrink-0 border-t border-border xl:h-auto xl:w-72 xl:flex-col xl:border-l xl:border-t-0">
            <section
              aria-label={t('manager.scripts')}
              className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3"
              data-testid="manager-scripts"
              data-tour="manager-scripts"
            >
              <h2 className="mb-2 mt-1 text-base text-foreground-secondary">
                {t('manager.scripts')}
              </h2>
              {!sessionLive && scripts.length > 0 && (
                <p className="mb-2 text-xs text-foreground-secondary">
                  {t('manager.markNeedsSession')}
                </p>
              )}
              {scripts.length === 0 && (
                <p className="text-sm text-foreground-secondary">{t('manager.noScripts')}</p>
              )}
              <ul className="flex flex-col gap-3">
                {scripts.map((script) => {
                  const id = nodeId('session-script', script.name);
                  return (
                    <li key={script.name}>
                      <Button
                        variant={focused === id ? 'secondary' : 'outline'}
                        className="h-11 w-full justify-start"
                        aria-pressed={focused === id}
                        data-testid={`manager-script-${script.name}`}
                        onClick={() => setChosen(id)}
                      >
                        <span className="truncate">{script.name}</span>
                      </Button>
                      <ul className="mt-1 text-sm text-foreground-secondary">
                        {(scenes[script.name] ?? []).map((scene, i) => {
                          const done = isPlayed(script.name, scene.title);
                          return (
                            <li key={i}>
                              <label className="flex min-h-11 items-center gap-2">
                                <input
                                  type="checkbox"
                                  className="size-5 shrink-0"
                                  checked={done}
                                  // Marking needs a running session; taking a mark away never does.
                                  disabled={!done && !sessionLive}
                                  data-testid={`manager-played-${script.name}-${scene.title}`}
                                  onChange={(event) =>
                                    void toggle(script.name, scene.title, event.target.checked)
                                  }
                                />
                                <span className={done ? 'line-through' : undefined}>
                                  {scene.title}
                                </span>
                                {done && <span className="sr-only">{t('manager.played')}</span>}
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section
              aria-label={t('manager.timeline')}
              className="min-h-0 min-w-0 flex-1 overflow-y-auto border-l border-border p-3 xl:border-l-0 xl:border-t"
              data-testid="manager-timeline"
            >
              <h2 className="mb-2 mt-1 text-base text-foreground-secondary">
                {t('manager.timeline')}
              </h2>
              {moments.length === 0 && (
                <p className="text-sm text-foreground-secondary">{t('manager.noMoments')}</p>
              )}
              {momentError && (
                <p role="alert" className="text-sm text-destructive">
                  {t('manager.momentFailed')}
                </p>
              )}
              <ol className="flex flex-col gap-2 border-l border-border pl-2">
                {moments.map((moment, i) => {
                  const id = nodeId('key-moment', moment.name);
                  return (
                    <li
                      key={moment.name}
                      ref={(el) => {
                        items.current[moment.name] = el;
                      }}
                      className="flex items-center gap-1"
                      data-testid={`manager-moment-${moment.name}`}
                    >
                      {!moment.locked && (
                        <Button
                          variant="ghost"
                          size="touch"
                          className="size-11 shrink-0 cursor-grab touch-none p-0"
                          aria-label={t('manager.drag', { name: moment.name })}
                          data-testid={`manager-drag-${moment.name}`}
                          onPointerDown={(event) =>
                            event.currentTarget.setPointerCapture(event.pointerId)
                          }
                          onPointerUp={(event) =>
                            move(moment.name, dropIndex(moment.name, event.clientY))
                          }
                          onKeyDown={(event) => {
                            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                            event.preventDefault();
                            move(moment.name, i + (event.key === 'ArrowUp' ? -1 : 1));
                          }}
                        >
                          <GripVertical className="size-4" aria-hidden="true" />
                        </Button>
                      )}
                      <Button
                        variant={focused === id ? 'secondary' : 'outline'}
                        className="h-auto min-h-11 min-w-0 flex-1 flex-col items-start py-1"
                        aria-pressed={focused === id}
                        data-testid={`manager-moment-focus-${moment.name}`}
                        onClick={() => setChosen(id)}
                      >
                        <span className="w-full truncate text-left">{moment.name}</span>
                        {moment.when && (
                          <span className="w-full truncate text-left text-xs opacity-80">
                            {moment.when}
                          </span>
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="touch"
                        className="size-11 shrink-0 p-0"
                        aria-label={t(moment.locked ? 'manager.unlock' : 'manager.lock', {
                          name: moment.name,
                        })}
                        data-testid={`manager-lock-${moment.name}`}
                        onClick={() =>
                          void rewrite(moment.name, 'locked', moment.locked ? 'false' : null)
                        }
                      >
                        {moment.locked ? (
                          <Lock className="size-4" aria-hidden="true" />
                        ) : (
                          <LockOpen className="size-4" aria-hidden="true" />
                        )}
                      </Button>
                    </li>
                  );
                })}
              </ol>
            </section>
          </div>
        </div>
      </main>
    </NotePreviewProvider>
  );
}
