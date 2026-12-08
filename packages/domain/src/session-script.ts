import { splitNote } from './note.js';

export interface Scene {
  title: string;
  body: string;
}

/**
 * The session script the story is at (spec 0.9): the one with the most recently set mark; with none, the first by
 * name; with no scripts, none. `marks` come oldest first, so of two set at the same instant the later one wins.
 * A mark of a script that is gone counts for nothing.
 */
export function currentSessionScript(
  scripts: readonly string[],
  marks: ReadonlyArray<{ script: string; at: string }>,
): string | null {
  let latest: { script: string; at: number } | undefined;
  for (const { script, at } of marks) {
    const time = Date.parse(at);
    if (scripts.includes(script) && (!latest || time >= latest.at)) latest = { script, at: time };
  }
  return latest?.script ?? [...scripts].sort((a, b) => a.localeCompare(b))[0] ?? null;
}

/** The scenes of a session script: each `##` heading and the text up to the next one (ADR-037). Fenced code never splits. */
export function splitScenes(content: string): Scene[] {
  const scenes: { title: string; lines: string[] }[] = [];
  let fenced = false;
  for (const line of splitNote(content).body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^##[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(line);
    if (heading) scenes.push({ title: heading[1]!, lines: [] });
    else scenes.at(-1)?.lines.push(line);
  }
  return scenes.map((s) => ({ title: s.title, body: s.lines.join('\n').trim() }));
}
