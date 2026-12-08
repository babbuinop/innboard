import { describe, expect, it } from 'vitest';
import { currentSessionScript } from '../src/session-script.js';

describe('currentSessionScript', () => {
  const marks = (...list: Array<[string, string]>) => list.map(([script, at]) => ({ script, at }));

  it('is the script with the most recent mark, whatever order the marks come in', () => {
    const scripts = ['Act 1', 'Act 2', 'Act 3'];
    expect(
      currentSessionScript(scripts, marks(['Act 3', '2026-01-02'], ['Act 2', '2026-01-03'])),
    ).toBe('Act 2');
    expect(
      currentSessionScript(scripts, marks(['Act 2', '2026-01-03'], ['Act 3', '2026-01-02'])),
    ).toBe('Act 2');
  });

  it('is the first by name with no marks, and none with no scripts', () => {
    expect(currentSessionScript(['Act 2', 'Act 1'], [])).toBe('Act 1');
    expect(currentSessionScript([], marks(['Act 1', '2026-01-01']))).toBeNull();
  });

  it('ignores the marks of a script that is gone', () => {
    expect(
      currentSessionScript(
        ['Act 1', 'Act 2'],
        marks(['Act 1', '2026-01-01'], ['Gone', '2026-02-01']),
      ),
    ).toBe('Act 1');
  });
});
