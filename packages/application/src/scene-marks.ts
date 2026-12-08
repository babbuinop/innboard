import {
  currentSessionScript,
  DomainError,
  noteKey,
  noteKindOf,
  parseNotePath,
  splitScenes,
} from '@innboard/domain';
import type { NoteFiles } from './note-service.js';
import type { CampaignScope, OpenCampaign } from './open-campaign.js';
import type { Clock } from './ports.js';

/** A scene the GM marked played (DOMAIN_MODEL §6a). `at` is ISO 8601. */
export interface SceneMark {
  script: string;
  scene: string;
  sessionId: string;
  at: string;
}

/** The open campaign's played marks: one per scene, so marking again moves it to the latest session. */
export interface SceneMarkRepository {
  /** Oldest first. */
  list(): Promise<SceneMark[]>;
  set(mark: SceneMark): Promise<void>;
  remove(script: string, scene: string): Promise<void>;
  /** The script's marks take the new name, replacing any mark an earlier script of that name left behind. */
  renameScript(from: string, to: string): Promise<void>;
}

/** Every session script by name, with the headings of its scenes, read from the notes folder. */
async function scriptsIn(files: NoteFiles, tolerant = true): Promise<Map<string, string[]>> {
  const scripts = new Map<string, string[]>();
  for (const path of await files.list()) {
    const where = parseNotePath(path);
    if (!where) continue;
    const content = await files.read(path).catch((error) => {
      // An unreadable file is a free note to the index; it must not make a mark look orphaned.
      if (!tolerant) throw error;
      return '';
    });
    if (noteKindOf(content) === 'session-script')
      scripts.set(
        where.name,
        splitScenes(content).map((scene) => scene.title),
      );
  }
  return scripts;
}

/** A mark whose script or scene heading is gone is dropped when the campaign opens (spec 0.9). */
export async function dropOrphanMarks(scope: CampaignScope): Promise<void> {
  // A read that fails drops nothing: the marks wait for the next open.
  const scripts = await scriptsIn(scope.notes, false).catch(() => null);
  if (!scripts) return;
  for (const mark of await scope.marks.list())
    if (!scripts.get(mark.script)?.includes(mark.scene))
      await scope.marks.remove(mark.script, mark.scene);
}

export interface SceneMarkState {
  marks: SceneMark[];
  /** The session script the story is at; `null` with no scripts. */
  current: string | null;
}

/** The played marks of the open campaign's session scripts (release 0.9). GM only; nothing here reaches a snapshot. */
export class SceneMarkService {
  constructor(private readonly deps: { campaign: OpenCampaign; clock: Clock }) {}

  async state(): Promise<SceneMarkState> {
    const scope = this.deps.campaign.current();
    const marks = await scope.marks.list();
    return {
      marks,
      current: currentSessionScript([...(await scriptsIn(scope.notes)).keys()], marks),
    };
  }

  /** Marking needs a running session; unmarking does not. A script or scene that is not there is `NOT_FOUND`. */
  async set(script: string, scene: string, played: boolean): Promise<void> {
    const scope = this.deps.campaign.current();
    const scripts = await scriptsIn(scope.notes);
    const name = [...scripts.keys()].find((n) => noteKey(n) === noteKey(script));
    if (name === undefined || !scripts.get(name)!.includes(scene))
      throw new DomainError('NOT_FOUND');
    if (!played) return scope.marks.remove(name, scene);
    const active = (await scope.sessions.list()).find((s) => s.status === 'ACTIVE');
    if (!active)
      throw new DomainError('BUSINESS_RULE_VIOLATION', {
        message: 'Start the session first.',
        details: [{ code: 'SESSION_NOT_STARTED' }],
      });
    await scope.marks.set({
      script: name,
      scene,
      sessionId: active.id,
      at: this.deps.clock.now().toISOString(),
    });
  }

  /** A script was renamed: its marks follow. */
  async renameScript(from: string, to: string): Promise<void> {
    const scope = this.deps.campaign.current();
    const names = new Set((await scope.marks.list()).map((m) => m.script));
    for (const name of names)
      if (noteKey(name) === noteKey(from)) await scope.marks.renameScript(name, to);
  }
}
