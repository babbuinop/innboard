import { describe, expect, it } from 'vitest';
import {
  assertNoteFolder,
  assertNoteName,
  type DomainError,
  noteKey,
  noteKindOf,
  parseNotePath,
} from '../src/index.js';

const codeOf = (action: () => void) => {
  try {
    action();
  } catch (error) {
    return (error as DomainError).details[0]?.code;
  }
  return undefined;
};

describe('the kind a note declares', () => {
  it('reads it from the frontmatter, whatever the line endings, quotes or byte-order mark', () => {
    expect(noteKindOf('---\nkind: npc\n---\n# Mira')).toBe('npc');
    expect(noteKindOf('---\r\ntags: [a]\r\nkind: "enemy"\r\n---\r\n# x')).toBe('enemy');
    expect(noteKindOf(String.fromCharCode(0xfeff) + "---\nkind: 'session-script'\n---\n")).toBe(
      'session-script',
    );
  });

  it('is a free note without a kind, with an unknown one, or with the line outside the frontmatter', () => {
    expect(noteKindOf('# just text')).toBe('free');
    expect(noteKindOf('---\ntags: []\n---\nkind: npc')).toBe('free');
    expect(noteKindOf('---\nkind: dragon\n---\n')).toBe('free');
    expect(noteKindOf('---\nkind: npc\n')).toBe('free');
  });
});

describe('a note name, the trust boundary of every path', () => {
  it('refuses a separator, a dot path, a hidden or edge-dotted one, and a link breaker', () => {
    const bad = ['a/b', 'a\\b', 'a|b', 'a[b', 'a]b'];
    for (const name of bad)
      expect(
        codeOf(() => assertNoteName(name)),
        name,
      ).toBe('BAD_NAME');
    for (const name of ['..', '.', '.hidden', 'end.', ' lead', 'trail '])
      expect(
        codeOf(() => assertNoteName(name)),
        name,
      ).toBe('BAD_EDGE');
    expect(codeOf(() => assertNoteName('a' + String.fromCharCode(7)))).toBe('BAD_NAME');
    expect(codeOf(() => assertNoteName('a' + String.fromCharCode(0)))).toBe('BAD_NAME');
  });

  it('refuses names the OS reserves, an empty one, and one too long in characters or in bytes', () => {
    for (const name of ['CON', 'nul.txt', 'Com1', 'lpt9']) {
      expect(
        codeOf(() => assertNoteName(name)),
        name,
      ).toBe('RESERVED');
    }
    expect(codeOf(() => assertNoteName(''))).toBe('REQUIRED');
    expect(codeOf(() => assertNoteName('x'.repeat(81)))).toBe('TOO_LONG');
    expect(codeOf(() => assertNoteName(String.fromCharCode(0x20ac).repeat(80)))).toBe('TOO_LONG');
  });

  it('accepts ordinary names, accents and spaces included', () => {
    for (const name of ['Mira', 'Citt\xe0 - TBD', 'Old mill (floor 2)', 'Console']) {
      expect(() => assertNoteName(name), name).not.toThrow();
    }
  });

  it('checks every folder of a path, and its depth', () => {
    expect(() => assertNoteFolder('')).not.toThrow();
    expect(() => assertNoteFolder('NPCs/Allies')).not.toThrow();
    for (const folder of ['..', 'a/../b', '/abs', 'a//b', 'a/', 'a/b/c/d/e/f/g'])
      expect(() => assertNoteFolder(folder), folder).toThrow();
  });

  it('tells two names apart neither by case nor by Unicode form', () => {
    expect(noteKey('MIRA')).toBe(noteKey('mira'));
    expect(noteKey('Caf\xe9')).toBe(noteKey('Cafe' + String.fromCharCode(0x301)));
  });

  it('splits a path back, and skips what is no note', () => {
    expect(parseNotePath('NPCs/Mira.md')).toEqual({ folder: 'NPCs', name: 'Mira' });
    expect(parseNotePath('Mira.md')).toEqual({ folder: '', name: 'Mira' });
    expect(parseNotePath('Mira.txt')).toBeNull();
    expect(parseNotePath('a/CON.md')).toBeNull();
  });
});
