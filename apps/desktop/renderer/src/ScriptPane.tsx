import { useEffect, useMemo, useState } from 'react';
import type { Api } from '@innboard/client';
import type { NoteIndexEntryResponse, SceneMarksResponse } from '@innboard/contracts';
import { splitScenes, type Scene } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Label } from '@innboard/ui';
import { NotePreview, type NoteTarget } from './NotePreview.js';

/**
 * The current session script, for Session mode (spec 0.9, "The Session-mode panes"): its scenes in written order, each
 * with a played toggle, its links tappable. Opening a link is the console's business (`onOpen`).
 */
export function ScriptPane({ api, onOpen }: { api: Api; onOpen(target: NoteTarget): void }) {
  const { t } = useTranslation('notes');
  const [index, setIndex] = useState<NoteIndexEntryResponse[] | null>(null);
  const [marks, setMarks] = useState<SceneMarksResponse | null>(null);
  /** The current script when the pane opened: marking a scene must not move the pane to another script. */
  const [start, setStart] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [read, setRead] = useState<{ name: string; scenes: Scene[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void Promise.all([api.notes(), api.sceneMarks().catch(() => null)]).then(
      ([list, current]) => {
        if (!alive) return;
        setIndex(list);
        setMarks(current);
        setStart(current?.current ?? null);
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [api]);

  const scripts = useMemo(
    () =>
      (index ?? [])
        .filter((note) => note.kind === 'session-script')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [index],
  );
  const known = (name: string | null) => scripts.find((script) => script.name === name);
  const script = known(picked) ?? known(start) ?? scripts[0];

  const name = script?.name;
  useEffect(() => {
    if (!name) return;
    let alive = true;
    api.readNote(name).then(
      (note) => alive && setRead({ name, scenes: splitScenes(note.content) }),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [api, name]);

  const isPlayed = (scene: string) =>
    marks?.marks.some((mark) => mark.script === name && mark.scene === scene) ?? false;
  const toggle = (scene: string, now: boolean) =>
    api
      .setSceneMark({ script: name!, scene, played: now })
      .catch(() => undefined)
      .then(() => api.sceneMarks())
      .then(setMarks, () => undefined);

  if (failed) return <p className="p-3 text-sm text-destructive">{t('pane.loadFailed')}</p>;
  if (index && !script)
    return <p className="p-3 text-sm text-foreground-secondary">{t('pane.noScripts')}</p>;
  const scenes = read && read.name === name ? read.scenes : [];
  return (
    <div className="flex flex-col gap-3 p-3" data-testid="script-pane">
      <div className="flex flex-col gap-1">
        <Label htmlFor="script-pick">{t('pane.pickScript')}</Label>
        <select
          id="script-pick"
          className="h-11 rounded-md border border-border bg-card px-2"
          value={name ?? ''}
          onChange={(event) => setPicked(event.target.value)}
        >
          {scripts.map((one) => (
            <option key={one.name} value={one.name}>
              {one.name}
            </option>
          ))}
        </select>
      </div>
      {read && read.name === name && scenes.length === 0 && (
        <p className="text-sm text-foreground-secondary">{t('pane.noScenes')}</p>
      )}
      <ol className="flex flex-col gap-3">
        {scenes.map((scene, i) => {
          const done = isPlayed(scene.title);
          return (
            <li key={i} className="flex flex-col gap-1 border-t border-border pt-2">
              <label className="flex min-h-11 items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  className="size-5 shrink-0"
                  checked={done}
                  data-testid={`script-played-${scene.title}`}
                  onChange={(event) => void toggle(scene.title, event.target.checked)}
                />
                <span className={done ? 'line-through' : undefined}>{scene.title}</span>
                {done && <span className="sr-only">{t('pane.played')}</span>}
              </label>
              <NotePreview content={scene.body} links={script?.links ?? []} onOpen={onOpen} />
            </li>
          );
        })}
      </ol>
    </div>
  );
}
